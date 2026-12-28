// Wtyczki Bluetooth LE (Web Bluetooth). Lista usług zebrana w Caruspex (MIT).
import { BufferedLink, ObdError, sleep } from './elm.js';

const u = s => `0000${s}-0000-1000-8000-00805f9b34fb`;
const PROFILES = [   // usługa, skąd czytać, dokąd pisać
  [u('fff0'), u('fff1'), u('fff2')], [u('18f0'), u('2af0'), u('2af1')], [u('ffe0'), u('ffe1'), u('ffe1')], [u('fee0'), u('fee1'), u('fee3')],
  ['e7810a71-73ae-499d-8c15-faa9aef0c3f2', 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f'],
  ['6e400001-b5a3-f393-e0a9-e50e24dcca9e', '6e400003-b5a3-f393-e0a9-e50e24dcca9e', '6e400002-b5a3-f393-e0a9-e50e24dcca9e'],
];
export const pickBle = () => navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: PROFILES.map(p => p[0]) });

export class BleLink extends BufferedLink {
  constructor(device) { super(); this.device = device; }

  async open() {
    this.gone = () => this.fail(new Error('rozłączono'));
    try {
      const server = await this.device.gatt.connect(), services = await server.getPrimaryServices();
      for (const [service, notify, write] of PROFILES) {
        const s = services.find(x => x.uuid === service);
        if (!s) continue;
        const chars = await s.getCharacteristics(), can = (c, ...p) => p.some(k => c.properties[k]);
        this.rx = chars.find(c => c.uuid === notify && can(c, 'notify', 'indicate')) ?? chars.find(c => can(c, 'notify', 'indicate'));
        this.tx = chars.find(c => c.uuid === write && can(c, 'write', 'writeWithoutResponse')) ?? chars.find(c => can(c, 'write', 'writeWithoutResponse'));
        if (this.rx && this.tx) break;
      }
      if (!this.rx || !this.tx) throw new ObdError('To urządzenie nie wygląda na wtyczkę OBD2 z Bluetooth LE.');
      this.device.addEventListener('gattserverdisconnected', this.gone);
      this.rx.addEventListener('characteristicvaluechanged', e => this.push(new Uint8Array(e.target.value.buffer, e.target.value.byteOffset, e.target.value.byteLength)));
      await this.rx.startNotifications();
      await sleep(200);
    } catch (e) {
      await this.close();
      throw e instanceof ObdError ? e : new ObdError('Nie mogę połączyć się przez Bluetooth. Zbliż się do wtyczki i zamknij inne apki, które z niej korzystają. (' + e.message + ')');
    }
  }

  async write(text) {
    if (this.err) throw this.err;
    const data = new TextEncoder().encode(text);
    for (let i = 0; i < data.length; i += 20) {   // najmniejsza ramka BLE
      const part = data.slice(i, i + 20);
      if (this.tx.properties.write) await this.tx.writeValueWithResponse(part); else await this.tx.writeValueWithoutResponse(part);
    }
  }

  async close() {
    this.device.removeEventListener('gattserverdisconnected', this.gone);
    if (this.device.gatt.connected) this.device.gatt.disconnect();
  }
}
