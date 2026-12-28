# Third party / Cudze materiały

## Caruspex

https://github.com/SenseiIssei/Caruspex, commit 275daa2. Used here:

- `data/*.json`: fault code texts, severity, advice, failure types and control unit addresses,
  converted by `tools/build_data.py`
- `js/units.js`, `js/ble.js`, OBDLink bus switching in `js/session.js`: request sequences, safety rules
  and Bluetooth service list, rewritten in JavaScript

The control unit addresses are facts Caruspex collected from opendbc, OVMS, evDash and OBDb;
its files in `data/ecus/` name the source of every row.

MIT License

Copyright (c) 2026 SenseiIssei

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
