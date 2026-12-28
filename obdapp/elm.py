"""Połączenie z adapterem ELM327 i składanie odpowiedzi sterowników."""
import re
import socket
import threading
import time


class ObdError(Exception):
    """Błąd z komunikatem gotowym do pokazania użytkownikowi."""


class LinkLost(ObdError):
    """Połączenie z adapterem przepadło."""


class NoData(ObdError):
    """Auto nie odpowiedziało na zapytanie."""


class Negative(ObdError):
    def __init__(self, code):
        self.code = code
        super().__init__("Sterownik odmówił (kod 0x%02X)" % code)


class SerialLink:
    def __init__(self, port, baud):
        import serial
        try:
            self.s = serial.Serial(port, baud, timeout=0.05, write_timeout=2)
        except (serial.SerialException, OSError) as e:
            text = str(e)
            if "Permission" in text or "Errno 13" in text:
                raise ObdError("Brak dostępu do portu %s. Na Linuxie: sudo usermod -aG dialout $USER "
                               "(Arch: uucp), potem wyloguj się i zaloguj." % port)
            raise ObdError("Nie mogę otworzyć portu %s: %s" % (port, text))

    def write(self, data):
        self.s.write(data)

    def read(self):
        return self.s.read(self.s.in_waiting or 1)

    def close(self):
        self.s.close()


class TcpLink:
    def __init__(self, host, port):
        try:
            self.s = socket.create_connection((host, port), timeout=5)
        except OSError as e:
            raise ObdError("Nie mogę połączyć się z %s:%s (%s). Czy laptop jest w sieci Wi-Fi wtyczki?"
                           % (host, port, e))
        self.s.settimeout(0.05)

    def write(self, data):
        self.s.sendall(data)

    def read(self):
        try:
            data = self.s.recv(4096)
        except socket.timeout:
            return b""
        if not data:
            raise OSError("adapter zamknął połączenie")
        return data

    def close(self):
        self.s.close()


PROTOCOLS = {
    "1": "J1850 PWM", "2": "J1850 VPW", "3": "ISO 9141-2", "4": "KWP2000 (5 baud)",
    "5": "KWP2000 (fast)", "6": "CAN 11 bit, 500 kb/s", "7": "CAN 29 bit, 500 kb/s",
    "8": "CAN 11 bit, 250 kb/s", "9": "CAN 29 bit, 250 kb/s",
}
CAN11, CAN29 = "68", "79"
FAILS = (
    ("UNABLETOCONNECT", "Brak łączności z autem. Włącz zapłon i sprawdź, czy wtyczka siedzi do końca."),
    ("BUSINIT:ERROR", "Brak łączności z autem. Włącz zapłon i spróbuj ponownie."),
    ("BUSINIT:...ERROR", "Brak łączności z autem. Włącz zapłon i spróbuj ponownie."),
    ("CANERROR", "Błąd magistrali CAN. Sprawdź zapłon i wtyczkę."),
    ("BUSERROR", "Błąd magistrali. Sprawdź zapłon i wtyczkę."),
    ("FBERROR", "Błąd adaptera. Odłącz go i podłącz ponownie."),
    ("BUFFERFULL", "Adapter zgubił część danych. Spróbuj ponownie."),
    ("DATAERROR", "Odebrano uszkodzone dane. Spróbuj ponownie."),
    ("RXERROR", "Odebrano uszkodzone dane. Spróbuj ponownie."),
    ("STOPPED", "Odczyt został przerwany. Spróbuj ponownie."),
)


def parse_messages(lines, proto):
    """Linie z adaptera (nagłówki włączone) -> {sterownik: [payload, ...]}."""
    out, pending = {}, {}
    for line in lines:
        if not re.fullmatch(r"[0-9A-F]+", line):
            continue
        if proto in CAN11 or proto in CAN29:
            n = 3 if proto in CAN11 else 8
            ecu, body = line[:n], line[n:]
            if len(body) < 4 or len(body) % 2:
                continue
            b = bytes.fromhex(body)
            kind = b[0] >> 4
            if kind == 0:
                size = b[0] & 15
                if len(b) - 1 < size:
                    raise ObdError("Odebrano niepełną odpowiedź. Spróbuj ponownie.")
                out.setdefault(ecu, []).append(b[1:1 + size])
            elif kind == 1:
                if ecu in pending:
                    raise ObdError("Odebrano niepełną odpowiedź. Spróbuj ponownie.")
                pending[ecu] = [((b[0] & 15) << 8) | b[1], bytearray(b[2:]), 1]
            elif kind == 2:
                p = pending.get(ecu)
                if not p or (b[0] & 15) != p[2] & 15:
                    raise ObdError("Zgubiono część odpowiedzi. Spróbuj ponownie.")
                p[1] += b[1:]
                p[2] += 1
                if len(p[1]) >= p[0]:
                    out.setdefault(ecu, []).append(bytes(p[1][:p[0]]))
                    del pending[ecu]
        else:
            if len(line) % 2 or len(line) < 10:
                continue
            b = bytes.fromhex(line)
            out.setdefault("%02X" % b[2], []).append(b[3:-1])
    if pending:
        raise ObdError("Odebrano niepełną odpowiedź. Spróbuj ponownie.")
    return out


class Elm:
    def __init__(self, link):
        self.link = link
        self.lock = threading.RLock()
        self.proto = None
        self.name = ""

    def command(self, cmd, timeout=5.0):
        """Wysyła komendę i zwraca linie odpowiedzi bez spacji."""
        with self.lock:
            try:
                self.link.write(cmd.encode("ascii") + b"\r")
                buf, end = bytearray(), time.monotonic() + timeout
                while b">" not in buf:
                    if time.monotonic() > end:
                        self._resync()
                        raise NoData("Adapter nie odpowiedział na czas.")
                    buf += self.link.read()
            except ObdError:
                raise
            except Exception as e:  # OSError albo SerialException
                raise LinkLost("Utracono połączenie z adapterem: %s" % e)
        text = bytes(buf).split(b">")[0].replace(b"\0", b"").decode("ascii", "ignore").upper()
        lines = []
        for raw in re.split(r"[\r\n]+", text):
            line = re.sub(r"\s", "", raw)
            line = re.sub(r"^SEARCHING\.*", "", line)
            line = re.sub(r"^BUSINIT:\.*OK", "", line)
            if line and line != cmd.upper().replace(" ", ""):
                lines.append(line)
        return lines

    def _resync(self):
        # Spacja przerywa trwającą komendę, a bezczynny ELM ją ignoruje.
        self.link.write(b" ")
        end = time.monotonic() + 0.4
        while time.monotonic() < end:
            self.link.read()

    def identify(self, timeout=1.5):
        try:
            return "".join(self.command("ATI", timeout))
        except NoData:
            return ""

    def start(self):
        self.command("ATZ", 5)
        for c in ("ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATSP0"):
            self.command(c)
        self.name = " ".join(self.command("ATI"))
        self._raw("0100", 20)
        got = "".join(self.command("ATDPN"))
        self.proto = got[-1:]
        if self.proto not in PROTOCOLS:
            raise ObdError("Nieobsługiwany protokół auta (%s)." % got)

    def _raw(self, cmd, timeout=8.0):
        lines = self.command(cmd, timeout)
        joined = "".join(lines)
        for mark, text in FAILS:
            if mark in joined:
                raise ObdError(text)
        if "NODATA" in joined:
            raise NoData("Auto nie odpowiedziało na zapytanie.")
        if "?" in lines:
            raise ObdError("Adapter nie rozumie komendy %s (słaby klon?)." % cmd)
        return lines

    def query(self, cmd, timeout=8.0):
        """Zapytanie OBD -> {sterownik: [payload z bajtem trybu]}. Odmowa wszystkich = Negative."""
        mode = int(cmd[:2], 16)
        good, refused = {}, None
        for ecu, msgs in parse_messages(self._raw(cmd, timeout), self.proto).items():
            for m in msgs:
                if len(m) >= 3 and m[0] == 0x7F and m[1] == mode:
                    if m[2] != 0x78:  # 0x78 = "czekaj, odpowiem później"
                        refused = m[2]
                elif m and m[0] == mode + 0x40:
                    good.setdefault(ecu, []).append(m)
        if good:
            return good
        if refused is not None:
            raise Negative(refused)
        raise NoData("Auto nie odpowiedziało na zapytanie.")

    def voltage(self):
        m = re.search(r"\d+\.\d+", "".join(self.command("ATRV")))
        return float(m.group()) if m else None

    def close(self):
        try:
            self.link.close()
        except Exception:
            pass


def open_serial(port, baud=None):
    """Otwiera port; bez podanej prędkości próbuje typowych."""
    for b in ([baud] if baud else [38400, 115200, 9600, 500000]):
        elm = Elm(SerialLink(port, b))
        try:
            # pierwsza próba może trafić na śmieci w buforze adaptera
            if "ELM" in elm.identify() or "ELM" in elm.identify():
                return elm
        except ObdError:
            elm.close()
            raise
        elm.close()
    raise ObdError("Na porcie %s nie odpowiada adapter ELM327." % port)
