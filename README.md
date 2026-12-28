# Diagnostyka OBD2

Odczyt i kasowanie błędów silnika, podgląd na żywo i zapis przejazdów. Linux i macOS, Python 3.9+.

    ./start.sh

Otworzy się przeglądarka z adresem http://127.0.0.1:8327. Pierwsze uruchomienie pobiera `pyserial`, potem internet
nie jest potrzebny. Na Debianie/Ubuntu może być potrzebne `sudo apt install python3-venv`.

- **Wtyczka:** ELM327 lub zgodna, przez USB, Wi-Fi albo Bluetooth widoczny jako port szeregowy. Bluetooth LE nie działa.
- **Linux, brak dostępu do portu:** `sudo usermod -aG dialout $USER` (Arch: `uucp`), potem zaloguj się ponownie.
- **Dane:** `dane/bledy` (kopie sprzed kasowania, zawierają VIN) i `dane/przejazdy` (CSV).
- **Testy:** `python3 -m unittest discover -s tests -t .`

Zakres: standardowe OBD2. ABS, poduszki, nadwozie i kodowanie funkcji nie są obsługiwane.
Marka jest rozpoznawana po VIN (`obdapp/brands.py`).
