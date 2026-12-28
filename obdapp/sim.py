"""Udawany adapter ELM327 z autem. Mówi tym samym tekstem co prawdziwy, więc testuje cały kod."""
import math
import time

VIN = {"can": b"WVWZZZ1KZ8W000000", "kwp": b"W0L000000X0000000"}


class SimLink:
    def __init__(self, kind="can", delay=0.02):
        self.kind, self.delay = kind, delay
        self.buf, self.out = b"", b""
        self.engine = True
        self.t0 = time.monotonic()
        self.stored = [0x0171, 0x0301] if kind == "can" else [0x0401, 0x0670, 0x0299, 0x1234]
        self.pending = [0x0420] if kind == "can" else []
        self.cleared = False

    def write(self, data):
        self.buf += data
        while b"\r" in self.buf:
            line, self.buf = self.buf.split(b"\r", 1)
            time.sleep(self.delay)
            self.out += (self.answer(line.decode().strip().upper()) + "\r\r>").encode()

    def read(self):
        out, self.out = self.out, b""
        if not out:
            time.sleep(0.01)
        return out

    def close(self):
        pass

    def answer(self, c):
        if c.startswith("AT"):
            return {"ATZ": "ELM327 v1.5", "ATI": "ELM327 v1.5", "ATRV": "14.1V" if self.engine else "12.4V",
                    "ATDPN": "A6" if self.kind == "can" else "A5"}.get(c, "OK")
        try:
            msgs = self.obd(bytes.fromhex(c))
        except ValueError:
            return "?"
        return "\r".join(f for m in msgs for f in self.frames(m)) if msgs else "NO DATA"

    def frames(self, m):
        if self.kind == "kwp":
            b = bytes([0x80 | len(m), 0xF1, 0x11]) + m
            return [(b + bytes([sum(b) & 255])).hex().upper()]
        if len(m) < 8:
            return ["7E8" + (bytes([len(m)]) + m).ljust(8, b"\xAA").hex().upper()]
        out = ["7E8" + (bytes([0x10 | len(m) >> 8, len(m) & 255]) + m[:6]).hex().upper()]
        for i, p in enumerate(range(6, len(m), 7)):
            out.append("7E8" + (bytes([0x20 | (i + 1) & 15]) + m[p:p + 7]).ljust(8, b"\xAA").hex().upper())
        return out

    def dtcs(self, mode, codes):
        raw = [c.to_bytes(2, "big") for c in codes]
        if self.kind == "can":
            return [bytes([mode, len(raw)]) + b"".join(raw)]
        return [bytes([mode]) + b"".join(raw[i:i + 3]).ljust(6, b"\0") for i in range(0, max(len(raw), 1), 3)]

    def obd(self, r):
        mode = r[0]
        if mode == 1 and len(r) == 2:
            d = self.pids().get(r[1])
            return [bytes([0x41, r[1]]) + d] if d else []
        if mode == 2 and len(r) == 3:
            if not self.stored:
                return []
            d = {2: self.stored[0].to_bytes(2, "big"), 0x0C: b"\x1F\x40", 0x0D: b"\x5A", 4: b"\x90", 5: b"\x7B"}.get(r[1])
            return [bytes([0x42, r[1], 0]) + d] if d else []
        if mode == 3:
            return self.dtcs(0x43, self.stored)
        if mode == 7:
            return self.dtcs(0x47, self.pending)
        if mode == 4:
            if self.engine:
                return [b"\x7F\x04\x22"]
            self.stored, self.pending, self.cleared = [], [], True
            return [b"\x44"]
        if mode == 9 and r[1:] == b"\x02":
            v = VIN[self.kind]
            if self.kind == "can":
                return [b"\x49\x02\x01" + v]
            v = v.rjust(20, b"\0")
            return [bytes([0x49, 2, i + 1]) + v[i * 4:i * 4 + 4] for i in range(5)]
        return [bytes([0x7F, mode, 0x11])]

    def pids(self):
        t = time.monotonic() - self.t0
        on = self.engine
        speed = max(0, 55 + 45 * math.sin(t / 12) + 8 * math.sin(t / 3)) if on else 0
        rpm = 850 + speed * 22 + 60 * math.sin(t * 2) if on else 0
        load = 20 + 25 * (1 + math.sin(t / 5)) if on else 0
        maf = rpm * load / 4500
        w = lambda v: int(max(0, min(65535, v))).to_bytes(2, "big")
        b = lambda v: bytes([int(max(0, min(255, v)))])
        diesel = self.kind == "kwp"
        p = {0x01: bytes([(0x80 if self.stored else 0) | len(self.stored)])
             + (b"\x0F\xEB" if diesel else b"\x07\xE5") + (b"\xEB" if self.cleared else b"\x00"),
             0x04: b(load * 2.55), 0x05: b(40 + min(90, 60 + t / 3)), 0x0B: b(30 + load * (1.8 if diesel else 1)),
             0x0C: w(rpm * 4), 0x0D: b(speed), 0x0F: b(40 + 24), 0x10: w(maf * 100), 0x11: b(load * 2)}
        if not diesel:
            p.update({0x06: b(128 + 6 * math.sin(t)), 0x07: b(146), 0x0E: b(148), 0x14: b(90 + 80 * math.sin(t * 3)) + b"\xFF",
                      0x2F: b(140), 0x42: w(14100 if on else 12400), 0x46: b(40 + 7)})
        for base in (0x40, 0x20, 0x00):
            bits = sum(1 << 31 - (k - base - 1) for k in p if base < k <= base + 0x20)
            if bits or base == 0:
                p[base] = bits.to_bytes(4, "big")
        return p
