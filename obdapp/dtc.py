"""Polskie opisy standardowych kodów błędów."""
RAW = """
P0010 Sterowanie zmiennymi fazami rozrządu (ssanie, bank 1): obwód
P0011 Zmienne fazy rozrządu (ssanie, bank 1): zbyt duże wyprzedzenie
P0012 Zmienne fazy rozrządu (ssanie, bank 1): zbyt duże opóźnienie
P0013 Sterowanie zmiennymi fazami rozrządu (wydech, bank 1): obwód
P0014 Zmienne fazy rozrządu (wydech, bank 1): zbyt duże wyprzedzenie
P0015 Zmienne fazy rozrządu (wydech, bank 1): zbyt duże opóźnienie
P0016 Niezgodność położenia wału korbowego i wałka rozrządu (bank 1, czujnik A)
P0017 Niezgodność położenia wału korbowego i wałka rozrządu (bank 1, czujnik B)
P0020 Sterowanie zmiennymi fazami rozrządu (ssanie, bank 2): obwód
P0021 Zmienne fazy rozrządu (ssanie, bank 2): zbyt duże wyprzedzenie
P0022 Zmienne fazy rozrządu (ssanie, bank 2): zbyt duże opóźnienie
P0045 Sterowanie doładowaniem: obwód otwarty
P0068 Niezgodność przepływu/ciśnienia powietrza z położeniem przepustnicy
P0069 Niezgodność ciśnienia w kolektorze i atmosferycznego
P0087 Za niskie ciśnienie paliwa na listwie
P0088 Za wysokie ciśnienie paliwa na listwie
P0089 Regulator ciśnienia paliwa: nieprawidłowe działanie
P0090 Regulator ciśnienia paliwa: obwód sterowania
P0093 Duży wyciek w układzie paliwowym
P0125 Za niska temperatura płynu do regulacji mieszanki
P0128 Silnik nie osiąga temperatury pracy (często termostat)
P0170 Korekta mieszanki (bank 1): nieprawidłowa
P0171 Mieszanka zbyt uboga (bank 1)
P0172 Mieszanka zbyt bogata (bank 1)
P0173 Korekta mieszanki (bank 2): nieprawidłowa
P0174 Mieszanka zbyt uboga (bank 2)
P0175 Mieszanka zbyt bogata (bank 2)
P0200 Obwód wtryskiwaczy
P0219 Przekroczone dopuszczalne obroty silnika
P0230 Pompa paliwa: obwód zasilania
P0234 Zbyt wysokie ciśnienie doładowania
P0251 Sterowanie dawką pompy wtryskowej: usterka
P0299 Zbyt niskie ciśnienie doładowania
P0300 Wypadanie zapłonów w wielu cylindrach
P0313 Wypadanie zapłonów przy małej ilości paliwa
P0315 Nie wyuczono odchyłek położenia wału korbowego
P0320 Sygnał obrotów silnika: usterka obwodu
P0380 Świece żarowe: obwód
P0381 Kontrolka świec żarowych: obwód
P0400 EGR: nieprawidłowy przepływ spalin
P0401 EGR: za mały przepływ spalin
P0402 EGR: za duży przepływ spalin
P0403 EGR: obwód sterowania
P0404 EGR: wartość poza zakresem
P0405 Czujnik EGR A: sygnał za niski
P0406 Czujnik EGR A: sygnał za wysoki
P0410 Układ powietrza wtórnego: usterka
P0411 Układ powietrza wtórnego: nieprawidłowy przepływ
P0420 Za niska sprawność katalizatora (bank 1)
P0421 Za niska sprawność katalizatora wstępnego (bank 1)
P0430 Za niska sprawność katalizatora (bank 2)
P0440 Układ odparowania paliwa (EVAP): usterka
P0441 EVAP: nieprawidłowy przepływ oczyszczania
P0442 EVAP: mała nieszczelność
P0443 EVAP: zawór oczyszczania, obwód
P0446 EVAP: sterowanie odpowietrzaniem
P0455 EVAP: duża nieszczelność (sprawdź korek wlewu)
P0456 EVAP: bardzo mała nieszczelność
P0480 Wentylator chłodnicy 1: obwód sterowania
P0481 Wentylator chłodnicy 2: obwód sterowania
P0505 Regulacja biegu jałowego: usterka
P0506 Za niskie obroty biegu jałowego
P0507 Za wysokie obroty biegu jałowego
P0560 Napięcie instalacji: nieprawidłowe
P0561 Napięcie instalacji: niestabilne
P0562 Napięcie instalacji za niskie
P0563 Napięcie instalacji za wysokie
P0571 Włącznik świateł stop / tempomat: obwód
P0600 Komunikacja wewnętrzna sterownika
P0601 Sterownik silnika: błąd sumy kontrolnej pamięci
P0602 Sterownik silnika: błąd programowania
P0603 Sterownik silnika: błąd pamięci podtrzymywanej
P0604 Sterownik silnika: błąd pamięci RAM
P0605 Sterownik silnika: błąd pamięci ROM
P0606 Sterownik silnika: błąd procesora
P0607 Sterownik silnika: nieprawidłowe działanie
P0615 Przekaźnik rozrusznika: obwód
P0620 Sterowanie alternatorem: obwód
P0627 Sterowanie pompą paliwa: obwód otwarty
P0638 Sterowanie przepustnicą: wartość poza zakresem
P0641 Napięcie odniesienia czujników A: obwód
P0642 Napięcie odniesienia czujników A: za niskie
P0643 Napięcie odniesienia czujników A: za wysokie
P0650 Kontrolka silnika: obwód
P0651 Napięcie odniesienia czujników B: obwód
P0670 Sterownik świec żarowych: obwód
P0685 Przekaźnik zasilania sterownika: obwód
P0700 Skrzynia biegów zgłasza błąd (odczytaj jej sterownik)
P0703 Włącznik świateł stop B: obwód
P0704 Włącznik pedału sprzęgła: obwód
P0730 Skrzynia: nieprawidłowe przełożenie
P0740 Sprzęgło przemiennika momentu: obwód
P0741 Sprzęgło przemiennika momentu: nie załącza się
P0742 Sprzęgło przemiennika momentu: zablokowane w załączeniu
P0780 Skrzynia: nieprawidłowa zmiana biegów
P2002 Za niska sprawność filtra DPF (bank 1)
P2096 Mieszanka za katalizatorem zbyt uboga (bank 1)
P2097 Mieszanka za katalizatorem zbyt bogata (bank 1)
P203F Za niski poziom AdBlue
P20EE Za niska sprawność katalizatora SCR (bank 1)
P2101 Silniczek przepustnicy: wartość poza zakresem
P2106 Przepustnica: ograniczenie mocy (tryb awaryjny)
P2111 Przepustnica zacięta w pozycji otwartej
P2112 Przepustnica zacięta w pozycji zamkniętej
P2122 Czujnik pedału gazu D: sygnał za niski
P2123 Czujnik pedału gazu D: sygnał za wysoki
P2127 Czujnik pedału gazu E: sygnał za niski
P2128 Czujnik pedału gazu E: sygnał za wysoki
P2135 Niezgodność czujników położenia przepustnicy A i B
P2138 Niezgodność czujników pedału gazu D i E
P2177 Mieszanka zbyt uboga poza biegiem jałowym (bank 1)
P2178 Mieszanka zbyt bogata poza biegiem jałowym (bank 1)
P2187 Mieszanka zbyt uboga na biegu jałowym (bank 1)
P2188 Mieszanka zbyt bogata na biegu jałowym (bank 1)
P2195 Sonda lambda B1S1: sygnał stale ubogi
P2196 Sonda lambda B1S1: sygnał stale bogaty
P2263 Doładowanie: nieprawidłowe działanie
P2279 Nieszczelność układu dolotowego
P242F Filtr DPF: nadmiar popiołu
P2458 Filtr DPF: nieprawidłowy czas wypalania
P2459 Filtr DPF: zbyt częste wypalanie
P2463 Filtr DPF: nadmiar sadzy
U0001 Szybka magistrala CAN: usterka
U0073 Magistrala CAN: komunikacja wyłączona
U0100 Brak komunikacji ze sterownikiem silnika
U0101 Brak komunikacji ze sterownikiem skrzyni
U0121 Brak komunikacji ze sterownikiem ABS
U0131 Brak komunikacji ze wspomaganiem kierownicy
U0140 Brak komunikacji ze sterownikiem nadwozia
U0151 Brak komunikacji ze sterownikiem poduszek
U0155 Brak komunikacji z zegarami
"""
CODES = dict(line.split(" ", 1) for line in RAW.strip().splitlines())

FIVE = ("usterka obwodu", "wartość poza zakresem", "sygnał za niski", "sygnał za wysoki", "sygnał przerywany")
for start, name in {
    0x100: "Przepływomierz powietrza", 0x105: "Czujnik ciśnienia w kolektorze",
    0x110: "Czujnik temperatury powietrza", 0x115: "Czujnik temperatury płynu",
    0x120: "Czujnik przepustnicy A", 0x180: "Czujnik temperatury paliwa A",
    0x190: "Czujnik ciśnienia na listwie", 0x220: "Czujnik przepustnicy B",
    0x235: "Czujnik doładowania A", 0x325: "Czujnik spalania stukowego 1",
    0x330: "Czujnik spalania stukowego 2", 0x335: "Czujnik położenia wału korbowego",
    0x340: "Czujnik położenia wałka rozrządu", 0x460: "Czujnik poziomu paliwa",
    0x520: "Czujnik ciśnienia oleju", 0x710: "Czujnik temperatury oleju skrzyni",
}.items():
    for i, t in enumerate(FIVE):
        CODES.setdefault("P0%03X" % (start + i), name + ": " + t)
for start, name in {130: "B1S1", 136: "B1S2", 150: "B2S1", 156: "B2S2"}.items():
    for i, t in enumerate(("usterka obwodu", "napięcie za niskie", "napięcie za wysokie",
                           "zbyt wolna reakcja", "brak aktywności", "usterka grzałki")):
        CODES["P0%d" % (start + i)] = "Sonda lambda %s: %s" % (name, t)
for start, name in {30: "B1S1", 36: "B1S2", 50: "B2S1", 56: "B2S2"}.items():
    for i, t in enumerate(("obwód", "sygnał za niski", "sygnał za wysoki")):
        CODES["P00%02d" % (start + i)] = "Grzałka sondy lambda %s: %s" % (name, t)
for c in range(1, 13):
    CODES["P03%02d" % c] = "Wypadanie zapłonów w cylindrze %d" % c
    CODES["P02%02d" % c] = "Wtryskiwacz cylindra %d: obwód" % c
    CODES["P03%02d" % (50 + c)] = "Cewka zapłonowa %s: obwód" % "ABCDEFGHIJKL"[c - 1]
for c in range(1, 9):
    CODES["P06%02d" % (70 + c)] = "Świeca żarowa cylindra %d: obwód" % c
    base = 261 + (c - 1) * 3
    CODES["P0%d" % base] = "Wtryskiwacz cylindra %d: sygnał za niski" % c
    CODES["P0%d" % (base + 1)] = "Wtryskiwacz cylindra %d: sygnał za wysoki" % c
    CODES["P0%d" % (base + 2)] = "Cylinder %d: nierówny udział w pracy silnika" % c
for i, t in enumerate(("usterka", "wartość poza zakresem", "brak sygnału", "sygnał przerywany")):
    CODES["P050%d" % i] = "Czujnik prędkości pojazdu: " + t
for g in range(1, 6):
    CODES["P073%d" % g] = "Skrzynia: nieprawidłowe przełożenie biegu %d" % g

GROUPS = {"0": "mieszanka i dolot", "1": "mieszanka i dolot", "2": "wtrysk paliwa", "3": "zapłon",
          "4": "emisja spalin", "5": "prędkość, bieg jałowy, zasilanie", "6": "sterownik silnika",
          "7": "skrzynia biegów", "8": "skrzynia biegów", "9": "skrzynia biegów",
          "A": "napęd hybrydowy", "B": "napęd hybrydowy", "C": "napęd hybrydowy"}
SYSTEMS = {"P": "napęd", "C": "podwozie", "B": "nadwozie", "U": "komunikacja"}


def describe(code):
    if code in CODES:
        return CODES[code]
    maker = code[1] == "1" or (code[0] == "P" and code[1] == "3" and code[2] in "0123") \
        or (code[0] in "CB" and code[1] == "2")
    if maker:
        return "Kod producenta (%s): szukaj opisu dla swojej marki" % SYSTEMS[code[0]]
    if code[0] == "P" and code[2] in GROUPS:
        return "Brak dokładnego opisu, obszar: " + GROUPS[code[2]]
    return "Brak dokładnego opisu, obszar: " + SYSTEMS[code[0]]
