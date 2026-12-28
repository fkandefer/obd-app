# Diagnostyka OBD2

[English](README.md) | **Polski**

**https://fkandefer.github.io/obd-app/**

Diagnostyka auta prosto w przeglądarce. Bez instalowania; po pierwszym wejściu działa też bez internetu.

- **Silnik:** odczyt i kasowanie błędów, warunki ich powstania, testy emisji, liczniki wypadania zapłonów
- **Całe auto:** błędy w ABS, poduszkach, skrzyni, zegarach i innych modułach, kasowane osobno w każdym
- **Po ludzku:** ponad 9300 kodów ogólnych i 6600 kodów marek, jak są poważne i co sprawdzić
- **Na żywo** z wykresami z 2 minut, zapis przejazdów do CSV, raport dla mechanika
- **Test wtyczki** i konsola tylko do odczytu. Przed każdym kasowaniem powstaje kopia

- **Przeglądarka:** Chrome lub Edge na komputerze (macOS, Linux, Windows); Chrome na Androidzie przez Bluetooth LE.
  Symulator działa w każdej nowszej. Przeglądarki na iPhonie nie połączą się z wtyczką.
- **Wtyczka:** ELM327 lub zgodna: USB, sparowany zwykły Bluetooth (komputer) albo Bluetooth LE. Bez Wi-Fi.
  OBDLink z dodatkowymi sieciami CAN skanuje też piny 3/11 i pin 1.
- **Linux, brak dostępu do portu:** `sudo usermod -aG dialout $USER` (Arch: `uucp`), potem zaloguj się ponownie.
- **Dane:** zostają w przeglądarce, nic nie jest nigdzie wysyłane. Pobrana kopia błędów zawiera VIN.
- **Zakres:** skan całego auta wymaga sieci CAN (większość aut od ok. 2008) i bramki, która przepuści zapytania.
  Bez: modułów grupy VW na TP 2.0 (ok. 2004-2012), modułów na K-Line i kodowania funkcji.

Sprawdzone na własnym symulatorze i na [ELM327-emulator](https://github.com/Ircama/ELM327-emulator); testy z prawdziwą
wtyczką i autem jeszcze przed nami. Najmniej pewne: BMW, starsze Ople i Saaby oraz dodatkowe sieci. Używasz na własną odpowiedzialność.

## Praca nad kodem

    python3 -m http.server 8327   # http://localhost:8327
    npm test                      # Node 22+, bez zależności

`js/elm.js` adapter i protokoły, `js/obd.js` znaczenie danych, `js/session.js` stan i zapis, `js/sim.js` symulator,
`js/app.js` interfejs, `js/units.js` sterowniki, `js/ble.js` Bluetooth LE, `js/knowledge.js` i `data/` kody i adresy.

Z emulatorem: `python -m elm -n 35111 -s car`, potem `EMU=35111 npm test`.

## Autorzy

Filip Kandefer i Claude (Anthropic). Kod powstał wspólnie z Claude Code.
Opisy kodów i adresy sterowników pochodzą z [Caruspex](https://github.com/SenseiIssei/Caruspex) (MIT), zob. [THIRD_PARTY.md](THIRD_PARTY.md).
