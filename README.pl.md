# Diagnostyka OBD2

[English](README.md) | **Polski**

**https://fkandefer.github.io/obd-app/**

Odczyt i kasowanie błędów silnika, podgląd na żywo i zapis przejazdów, prosto w przeglądarce. Bez instalowania;
po pierwszym wejściu działa też bez internetu.

- **Przeglądarka:** Chrome lub Edge na komputerze (macOS, Linux, Windows). Symulator działa w każdej nowszej.
- **Wtyczka:** ELM327 lub zgodna, na USB. Wi-Fi i Bluetooth LE nie są obsługiwane.
- **Linux, brak dostępu do portu:** `sudo usermod -aG dialout $USER` (Arch: `uucp`), potem zaloguj się ponownie.
- **Dane:** zostają w przeglądarce, nic nie jest nigdzie wysyłane. Pobrana kopia błędów zawiera VIN.
- **Zakres:** standardowe OBD2. Bez ABS, poduszek, nadwozia i kodowania funkcji.

Sprawdzone na symulatorze; testy z prawdziwą wtyczką i autem jeszcze przed nami. Używasz na własną odpowiedzialność.

## Praca nad kodem

    python3 -m http.server 8327   # http://localhost:8327
    npm test                      # Node 22+, bez zależności

`js/elm.js` adapter i protokoły, `js/obd.js` znaczenie danych, `js/session.js` stan i zapis, `js/sim.js` symulator,
`js/app.js` interfejs, `js/dtc.js` opisy kodów, `js/brands.js` marki.

## Autorzy

Filip Kandefer i Claude (Anthropic). Kod powstał wspólnie z Claude Code.
