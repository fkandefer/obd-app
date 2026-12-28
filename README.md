# OBD2 Diagnostics

**English** | [Polski](README.pl.md)

**https://fkandefer.github.io/obd-app/**

Car diagnostics right in the browser. Nothing to install; after the first visit it also works offline.
The app itself is in Polish.

- **Engine:** read and clear fault codes, freeze frame, emission tests, misfire counters
- **Whole car:** faults in ABS, airbags, gearbox, instruments and other modules, cleared one module at a time
- **Plain words:** 9,300+ generic and 6,600+ brand codes, how serious they are and what to check
- **Live data** with 2-minute charts, trip log to CSV, report for the mechanic
- **Adapter test** and a read-only console. Every clear is preceded by a backup

- **Browser:** Chrome or Edge on a computer (macOS, Linux, Windows); Chrome on Android over Bluetooth LE.
  The simulator runs in any recent browser. iPhone browsers cannot reach an adapter.
- **Adapter:** ELM327 or compatible, over USB, paired classic Bluetooth (computer) or Bluetooth LE. Wi-Fi is not supported.
  An OBDLink with extra CAN buses can also scan pins 3/11 and pin 1.
- **Linux, no access to the port:** `sudo usermod -aG dialout $USER` (Arch: `uucp`), then log in again.
- **Data:** stays in your browser, nothing is sent anywhere. A downloaded fault code backup contains the VIN.
- **Scope:** whole-car scan needs CAN (most cars since about 2008) and a gateway that lets requests through.
  Not covered: VW group modules on TP 2.0 (about 2004 to 2012), modules on K-Line, feature coding.

Tested on its own simulator and on [ELM327-emulator](https://github.com/Ircama/ELM327-emulator);
not yet tried with a real adapter and car. BMW, older Opel/Saab and the extra buses are the least certain. Use at your own risk.

## Development

    python3 -m http.server 8327   # http://localhost:8327
    npm test                      # Node 22+, no dependencies

`js/elm.js` adapter and protocols, `js/obd.js` data decoding, `js/session.js` state and storage, `js/sim.js` simulator,
`js/app.js` interface, `js/units.js` control units, `js/ble.js` Bluetooth LE, `js/knowledge.js` and `data/` codes and addresses.

Against the emulator: `python -m elm -n 35111 -s car`, then `EMU=35111 npm test`.

## Authors

Filip Kandefer and Claude (Anthropic). The code was written together with Claude Code.
Fault code texts and control unit addresses come from [Caruspex](https://github.com/SenseiIssei/Caruspex) (MIT), see [THIRD_PARTY.md](THIRD_PARTY.md).
