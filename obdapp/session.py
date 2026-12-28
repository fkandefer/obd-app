"""Stan połączenia, odczyt w tle, kasowanie z kopią, zapis przejazdów."""
import csv
import json
import threading
import time
from datetime import datetime
from pathlib import Path

from . import obd
from .brands import brand_of
from .elm import PROTOCOLS, Elm, LinkLost, Negative, NoData, ObdError, TcpLink, open_serial
from .sim import SimLink

DATA = Path(__file__).resolve().parent.parent / "dane"


def stamp():
    return datetime.now().strftime("%Y-%m-%d_%H-%M-%S-%f")[:-3]


class Session:
    def __init__(self, data=DATA):
        self.data = Path(data)
        self.guard = threading.RLock()  # połączenie, kasowanie i nagrywanie nie mogą się nakładać
        self.elm = self.sim = self.thread = self.info = self.trip = None
        self.error = None
        self.values, self.wanted, self.fuel = {}, [], "auto"
        self.volts = None
        self.stop = threading.Event()

    # --- połączenie
    def connect(self, req):
        with self.guard:
            self.disconnect()
            kind = req.get("kind")
            sim = None
            if kind == "sim":
                sim = SimLink("kwp" if req.get("car") == "kwp" else "can")
                elm = Elm(sim)
            elif kind == "wifi":
                elm = Elm(TcpLink(str(req.get("host") or "192.168.0.10"), int(req.get("tcp") or 35000)))
            elif kind == "serial" and req.get("port"):
                elm = open_serial(str(req["port"]), int(req["baud"]) if req.get("baud") else None)
            else:
                raise ObdError("Wybierz port wtyczki.")
            try:
                elm.start()
                sup = obd.supported(elm)
                vin = obd.read_vin(elm)
                status = obd.read_status(elm)
            except BaseException:
                elm.close()
                raise
            self.elm, self.sim, self.error, self.values = elm, sim, None, {}
            self.volts = None
            self.info = {"adapter": elm.name, "protocol": PROTOCOLS[elm.proto], "vin": vin, "brand": brand_of(vin),
                         "diesel": status["diesel"] if status else None, "sim": bool(sim),
                         "pids": [{"id": p, "name": v[0], "unit": v[1]} for p, v in obd.PIDS.items() if p in sup]}
            self.sup = sup
            self.wanted = [p for p in (0x0C, 0x0D, 0x05, 0x04, 0x0B, 0x0F) if p in sup]
            self.stop = threading.Event()
            self.thread = threading.Thread(target=self._poll, args=(elm, self.stop), daemon=True)
            self.thread.start()

    def disconnect(self):
        with self.guard:
            self.stop.set()
            if self.thread and self.thread is not threading.current_thread():
                self.thread.join(12)
            self.thread = None
            self.trip_stop()
            if self.elm:
                self.elm.close()
            self.elm = self.sim = self.info = None
            self.values = {}

    def need(self):
        elm = self.elm
        if not elm:
            raise ObdError("Brak połączenia z autem.")
        return elm

    # --- podgląd na żywo
    def fuel_kind(self):
        if self.fuel != "auto":
            return self.fuel
        d = self.info and self.info["diesel"]
        return None if d is None else "diesel" if d else "benzyna"

    def _poll(self, elm, stop):
        cycle, last = 0, None
        while not stop.is_set():
            try:
                need = list(dict.fromkeys(self.wanted + [p for p in (0x0D, 0x5E if 0x5E in self.sup else 0x10) if p in self.sup]))
                new = {}
                for pid in need:
                    if stop.is_set():
                        return
                    if pid in obd.SLOW and cycle % 10 and pid in self.values:
                        new[pid] = self.values[pid]
                    else:
                        new[pid] = obd.value(elm, pid)
                if cycle % 10 == 0:
                    self.volts = elm.voltage()
                self.values = new
                self.error = "Auto nie odpowiada. Sprawdź zapłon." if need and all(v is None for v in new.values()) else None
                now = time.monotonic()
                self._trip_row(new, now - last if last else 0)
                last, cycle = now, cycle + 1
            except LinkLost as e:
                self.error = str(e)
                self.values = {}
                self._drop(elm)
                return
            except (ObdError, OSError) as e:
                self.error = str(e)
                last = None
                stop.wait(1)
            stop.wait(0.1)

    def _drop(self, elm):
        # bez self.guard: disconnect() mógłby właśnie czekać na ten wątek
        elm.close()
        if self.elm is elm:
            self.elm = self.sim = self.info = None
        self.trip_stop()

    def state(self):
        vals = dict(self.values)
        rate, est = obd.fuel_rate(vals, self.fuel_kind())
        speed = vals.get(0x0D)
        t = self.trip
        return {"connected": bool(self.elm), "info": self.info, "error": self.error, "volts": self.volts,
                "values": vals, "wanted": self.wanted, "fuel": self.fuel,
                "engine": self.sim.engine if self.sim else None,
                "lph": rate and round(rate, 2), "estimated": est,
                "l100": round(rate / speed * 100, 1) if rate is not None and speed and speed > 5 else None,
                "trip": t and {k: t[k] for k in ("name", "km", "litres", "seconds")}}

    def settings(self, req):
        if "wanted" in req:
            self.need()
            self.wanted = [int(p) for p in req["wanted"] if int(p) in obd.PIDS and int(p) in self.sup]
        if req.get("fuel") in ("auto", "benzyna", "diesel", "inne"):
            self.fuel = req["fuel"]
        if "engine" in req and self.sim:
            self.sim.engine = bool(req["engine"])

    # --- błędy
    def codes(self):
        elm = self.need()
        with elm.lock:
            return {"stored": obd.read_codes(elm, "03"), "pending": obd.read_codes(elm, "07"),
                    "permanent": obd.read_codes(elm, "0A"), "status": obd.read_status(elm),
                    "freeze": obd.read_freeze(elm)}

    def save_codes(self, codes, why):
        folder = self.data / "bledy"
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / (stamp() + ".json")
        info = self.info or {}
        path.write_text(json.dumps({"czas": datetime.now().isoformat(timespec="seconds"), "powod": why,
                                    "symulator": info.get("sim"), "marka": info.get("brand"), "vin": info.get("vin"),
                                    "bledy": codes}, ensure_ascii=False, indent=2), "utf-8")
        return path

    def clear(self, req):
        if req.get("confirm") is not True:
            raise ObdError("Kasowanie wymaga potwierdzenia.")
        with self.guard:
            elm = self.need()
            with elm.lock:
                rpm = obd.value(elm, 0x0C)
                if rpm:
                    raise ObdError("Silnik pracuje. Zgaś go, zostaw włączony zapłon i spróbuj ponownie.")
                before = self.codes()
                if before["stored"] is None:
                    raise ObdError("Nie udało się odczytać błędów, więc niczego nie kasuję.")
                try:
                    path = self.save_codes(before, "przed kasowaniem")
                except OSError as e:
                    raise ObdError("Nie mogę zapisać kopii błędów, więc niczego nie kasuję: %s" % e)
                try:
                    elm.query("04", 10)
                except Negative as e:
                    if e.code == 0x22:
                        raise ObdError("Sterownik odmówił: warunki niespełnione. Zapłon włączony, silnik zgaszony?")
                    raise ObdError("Sterownik odmówił skasowania (kod 0x%02X)." % e.code)
                except NoData:
                    raise ObdError("Sterownik nie potwierdził kasowania. Odczytaj błędy ponownie i sprawdź.")
                time.sleep(0 if self.sim else 1)
                return {"backup": path.name, "codes": self.codes()}

    def history(self):
        out = []
        for p in sorted((self.data / "bledy").glob("*.json"), reverse=True)[:100]:
            try:
                out.append(json.loads(p.read_text("utf-8")))
            except (OSError, ValueError):
                continue
        return out

    # --- przejazdy
    def trip_start(self):
        with self.guard:
            self.need()
            if self.trip:
                return
            folder = self.data / "przejazdy"
            folder.mkdir(parents=True, exist_ok=True)
            pids = [p["id"] for p in self.info["pids"] if p["id"] in self.wanted or p["id"] == 0x0D]
            path = folder / (stamp() + ("_symulator" if self.sim else "") + ".csv")
            f = path.open("w", newline="", encoding="utf-8-sig")
            w = csv.writer(f, delimiter=";")
            w.writerow(["czas"] + ["%s [%s]" % obd.PIDS[p][:2] for p in pids] + ["l/h", "km", "litry"])
            self.trip = {"name": path.name, "file": f, "csv": w, "pids": pids, "km": 0.0, "litres": None, "seconds": 0.0,
                         "lock": threading.Lock()}

    def _trip_row(self, vals, dt):
        t = self.trip
        if not t:
            return
        with t["lock"]:
            if t["file"].closed:
                return
            rate, _ = obd.fuel_rate(vals, self.fuel_kind())
            dt = min(dt, 5)
            t["seconds"] += dt
            t["km"] += (vals.get(0x0D) or 0) * dt / 3600
            if rate is not None:
                t["litres"] = (t["litres"] or 0) + rate * dt / 3600
            num = lambda v, n=2: "" if v is None else str(round(v, n)).replace(".", ",")
            t["csv"].writerow([datetime.now().isoformat(timespec="milliseconds")] + [num(vals.get(p)) for p in t["pids"]]
                              + [num(rate), num(t["km"], 3), num(t["litres"], 4)])
            t["file"].flush()

    def trip_stop(self):
        t, self.trip = self.trip, None
        if t:
            with t["lock"]:
                t["file"].close()

    def trips(self):
        return [{"name": p.name, "size": p.stat().st_size}
                for p in sorted((self.data / "przejazdy").glob("*.csv"), reverse=True)[:100]]
