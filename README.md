# OBD2 Diagnostics

**English** | [Polski](README.pl.md)

**https://fkandefer.github.io/obd-app/**

Read and clear engine fault codes, watch live data and record trips, right in the browser. Nothing to install;
after the first visit it also works offline. The app itself is in Polish.

- **Browser:** Chrome or Edge on a computer (macOS, Linux, Windows). The simulator runs in any recent browser.
- **Adapter:** ELM327 or compatible, over USB. Wi-Fi and Bluetooth LE are not supported.
- **Linux, no access to the port:** `sudo usermod -aG dialout $USER` (Arch: `uucp`), then log in again.
- **Data:** stays in your browser, nothing is sent anywhere. A downloaded fault code backup contains the VIN.
- **Scope:** standard OBD2. No ABS, airbags, body modules or feature coding.

Tested on the simulator; not yet tried with a real adapter and car. Use at your own risk.

## Development

    python3 -m http.server 8327   # http://localhost:8327
    npm test                      # Node 22+, no dependencies

`js/elm.js` adapter and protocols, `js/obd.js` data decoding, `js/session.js` state and storage, `js/sim.js` simulator,
`js/app.js` interface, `js/dtc.js` code descriptions, `js/brands.js` car brands.

## Authors

Filip Kandefer and Claude (Anthropic). The code was written together with Claude Code.
