"""Znaczenie danych OBD2: błędy, parametry, VIN, gotowość testów."""
from .elm import NoData, Negative, CAN11, CAN29
from .dtc import describe

# pid: (nazwa, jednostka, liczba bajtów, przelicznik)
PIDS = {
    0x04: ("Obciążenie silnika", "%", 1, lambda d: d[0] * 100 / 255),
    0x05: ("Temperatura płynu", "°C", 1, lambda d: d[0] - 40),
    0x06: ("Korekta paliwa krótka, bank 1", "%", 1, lambda d: d[0] * 100 / 128 - 100),
    0x07: ("Korekta paliwa długa, bank 1", "%", 1, lambda d: d[0] * 100 / 128 - 100),
    0x08: ("Korekta paliwa krótka, bank 2", "%", 1, lambda d: d[0] * 100 / 128 - 100),
    0x09: ("Korekta paliwa długa, bank 2", "%", 1, lambda d: d[0] * 100 / 128 - 100),
    0x0A: ("Ciśnienie paliwa", "kPa", 1, lambda d: d[0] * 3),
    0x0B: ("Ciśnienie w kolektorze", "kPa", 1, lambda d: d[0]),
    0x0C: ("Obroty", "obr/min", 2, lambda d: (d[0] * 256 + d[1]) / 4),
    0x0D: ("Prędkość", "km/h", 1, lambda d: d[0]),
    0x0E: ("Wyprzedzenie zapłonu", "°", 1, lambda d: d[0] / 2 - 64),
    0x0F: ("Temperatura powietrza w dolocie", "°C", 1, lambda d: d[0] - 40),
    0x10: ("Przepływ powietrza", "g/s", 2, lambda d: (d[0] * 256 + d[1]) / 100),
    0x11: ("Przepustnica", "%", 1, lambda d: d[0] * 100 / 255),
    0x14: ("Sonda lambda B1S1", "V", 2, lambda d: d[0] / 200),
    0x15: ("Sonda lambda B1S2", "V", 2, lambda d: d[0] / 200),
    0x1F: ("Czas od uruchomienia", "s", 2, lambda d: d[0] * 256 + d[1]),
    0x21: ("Dystans z zapaloną kontrolką", "km", 2, lambda d: d[0] * 256 + d[1]),
    0x23: ("Ciśnienie na listwie", "bar", 2, lambda d: (d[0] * 256 + d[1]) / 10),
    0x2C: ("EGR zadany", "%", 1, lambda d: d[0] * 100 / 255),
    0x2F: ("Poziom paliwa", "%", 1, lambda d: d[0] * 100 / 255),
    0x31: ("Dystans od kasowania błędów", "km", 2, lambda d: d[0] * 256 + d[1]),
    0x33: ("Ciśnienie atmosferyczne", "kPa", 1, lambda d: d[0]),
    0x3C: ("Temperatura katalizatora", "°C", 2, lambda d: (d[0] * 256 + d[1]) / 10 - 40),
    0x42: ("Napięcie sterownika", "V", 2, lambda d: (d[0] * 256 + d[1]) / 1000),
    0x46: ("Temperatura na zewnątrz", "°C", 1, lambda d: d[0] - 40),
    0x49: ("Pedał gazu", "%", 1, lambda d: d[0] * 100 / 255),
    0x5C: ("Temperatura oleju", "°C", 1, lambda d: d[0] - 40),
    0x5E: ("Zużycie paliwa", "l/h", 2, lambda d: (d[0] * 256 + d[1]) / 20),
}
SLOW = {0x05, 0x0F, 0x21, 0x2F, 0x31, 0x33, 0x3C, 0x42, 0x46, 0x5C}
ECUS = {"7E8": "Silnik", "18DAF110": "Silnik", "10": "Silnik", "11": "Silnik",
        "7E9": "Skrzynia biegów", "18DAF118": "Skrzynia biegów", "18": "Skrzynia biegów"}
MAIN = ("7E8", "18DAF110", "10", "11")


def main_ecu(answers):
    return next((e for e in MAIN if e in answers), sorted(answers)[0])


def is_can(elm):
    return elm.proto in CAN11 or elm.proto in CAN29


def code_text(a, b):
    return "PCBU"[a >> 6] + "%d%X%02X" % ((a >> 4) & 3, a & 15, b)


def decode_dtcs(payload, can):
    if can:
        body = payload[2:2 + payload[1] * 2] if len(payload) > 1 else b""
    else:
        body = payload[1:]
    pairs = [(body[i], body[i + 1]) for i in range(0, len(body) - 1, 2)]
    return [code_text(a, b) for a, b in pairs if a or b]


def read_codes(elm, mode):
    """Lista błędów albo None, gdy auto nie odpowiada na ten tryb (to NIE znaczy: brak błędów)."""
    try:
        answers = elm.query(mode)
    except (NoData, Negative):
        return None
    out, seen = [], set()
    for ecu, msgs in answers.items():
        for m in msgs:
            for c in decode_dtcs(m, is_can(elm)):
                if (ecu, c) not in seen:
                    seen.add((ecu, c))
                    out.append({"code": c, "ecu": ECUS.get(ecu, "Sterownik " + ecu), "text": describe(c)})
    return out


def read_pid(elm, pid):
    try:
        ans = elm.query("01%02X" % pid)
    except (NoData, Negative):
        return None
    ans = {e: [m for m in ms if len(m) > 1 and m[1] == pid] for e, ms in ans.items()}
    ans = {e: ms for e, ms in ans.items() if ms}
    return ans[main_ecu(ans)][0][2:] if ans else None


def value(elm, pid):
    d = read_pid(elm, pid)
    _, _, n, fn = PIDS[pid]
    return round(fn(d), 2) if d is not None and len(d) >= n else None


def supported(elm):
    found = set()
    for base in range(0x00, 0xE0, 0x20):
        try:
            ans = elm.query("01%02X" % base)
        except (NoData, Negative):
            break
        for ms in ans.values():
            for m in ms:
                if len(m) >= 6 and m[1] == base:
                    bits = int.from_bytes(m[2:6], "big")
                    found |= {base + i + 1 for i in range(32) if bits >> (31 - i) & 1}
        if base + 0x20 not in found:
            break
    return found


def read_vin(elm):
    try:
        ans = elm.query("0902")
    except (NoData, Negative):
        return None
    msgs = [m for m in ans[main_ecu(ans)] if len(m) > 3 and m[1] == 2]
    raw = b"".join(m[3:] for m in sorted(msgs, key=lambda m: m[2]))
    vin = "".join(chr(c) for c in raw if chr(c).isalnum() and c < 128)
    return vin[-17:] if len(vin) >= 17 else None


COMMON = ("Wypadanie zapłonów", "Układ paliwowy", "Podzespoły")
SPARK = ("Katalizator", "Grzanie katalizatora", "Odparowanie paliwa (EVAP)", "Powietrze wtórne", None,
         "Sonda lambda", "Grzałka sondy lambda", "EGR / zmienne fazy")
DIESEL = ("Katalizator NMHC", "NOx / SCR", None, "Doładowanie", None, "Czujnik spalin", "Filtr DPF", "EGR / zmienne fazy")


def read_status(elm):
    d = read_pid(elm, 0x01)
    if d is None or len(d) < 4:
        return None
    tests = [{"name": n, "ready": not d[1] >> (i + 4) & 1} for i, n in enumerate(COMMON) if d[1] >> i & 1]
    diesel = bool(d[1] & 8)
    for i, n in enumerate(DIESEL if diesel else SPARK):
        if n and d[2] >> i & 1:
            tests.append({"name": n, "ready": not d[3] >> i & 1})
    return {"mil": bool(d[0] & 0x80), "count": d[0] & 0x7F, "diesel": diesel, "tests": tests}


def read_freeze(elm):
    """Zapis warunków z chwili wystąpienia błędu."""
    try:
        ans = elm.query("020200")
        m = ans[main_ecu(ans)][0]
        if len(m) < 5 or not (m[3] or m[4]):
            return None
        out = {"code": code_text(m[3], m[4]), "values": []}
    except (NoData, Negative):
        return None
    for pid in (0x0C, 0x0D, 0x04, 0x05, 0x0F, 0x0B, 0x06, 0x07):
        try:
            ans = elm.query("02%02X00" % pid)
        except (NoData, Negative):
            continue
        m = ans[main_ecu(ans)][0]
        name, unit, n, fn = PIDS[pid]
        if len(m) >= 3 + n and m[1] == pid:
            out["values"].append({"name": name, "unit": unit, "value": round(fn(m[3:]), 1)})
    return out


def fuel_rate(vals, fuel):
    """l/h ze sterownika albo szacunek z przepływu powietrza. W dieslu z przepływu się nie da."""
    if vals.get(0x5E) is not None:
        return vals[0x5E], False
    if fuel == "benzyna" and vals.get(0x10) is not None:
        return vals[0x10] * 3600 / (14.7 * 745), True
    return None, False
