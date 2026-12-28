import tempfile, time, unittest
from obdapp import obd
from obdapp.dtc import CODES, describe
from obdapp.elm import Elm, LinkLost, ObdError, parse_messages
from obdapp.session import Session
from obdapp.sim import SimLink


class Parse(unittest.TestCase):
    def test_two_ecus_interleaved(self):
        got = parse_messages(["7E8100A430401030201", "7E9024300", "7E82102030420AAAAAA"], "6")
        self.assertEqual(obd.decode_dtcs(got["7E8"][0], True), ["P0103", "P0201", "P0203", "P0420"])
        self.assertEqual(obd.decode_dtcs(got["7E9"][0], True), [])

    def test_missing_frame_is_error(self):
        with self.assertRaises(ObdError):
            parse_messages(["7E8100A430401030201"], "6")

    def test_29bit(self):
        self.assertEqual(parse_messages(["18DAF11004410C1AF8AAAAAA"], "7")["18DAF110"], [b"\x41\x0C\x1A\xF8"])

    def test_letters(self):
        self.assertEqual([obd.code_text(a, 0x23) for a in (0x01, 0x41, 0x81, 0xC1, 0x34)],
                         ["P0123", "C0123", "B0123", "U0123", "P3423"])

    def test_descriptions(self):
        self.assertEqual(describe("P0135"), "Sonda lambda B1S1: usterka grzałki")
        self.assertEqual(describe("P0161"), "Sonda lambda B2S2: usterka grzałki")
        self.assertIn("cylindra 8", describe("P0282"))
        self.assertIn("producenta", describe("P1234"))
        self.assertTrue(all(len(c) == 5 for c in CODES))


class Flow(unittest.TestCase):
    def run_car(self, car, vin, brand, codes):
        with tempfile.TemporaryDirectory() as d:
            s = Session(d)
            s.connect({"kind": "sim", "car": car})
            self.assertEqual((s.info["vin"], s.info["brand"]), (vin, brand))
            got = s.codes()
            self.assertEqual([c["code"] for c in got["stored"]], codes)
            self.assertIsNone(got["permanent"])
            self.assertEqual(got["freeze"]["code"], codes[0])
            self.assertTrue(got["status"]["mil"])
            with self.assertRaisesRegex(ObdError, "Silnik pracuje"):
                s.clear({"confirm": True})
            self.assertEqual(s.history(), [])
            s.trip_start()
            time.sleep(1.5)
            st = s.state()
            self.assertGreater(st["values"][0x0C], 500)
            self.assertGreater(st["trip"]["km"], 0)
            self.assertEqual(st["lph"] is None, car == "kwp")
            s.settings({"engine": False})
            with self.assertRaises(ObdError):
                s.clear({})
            after = s.clear({"confirm": True})
            self.assertEqual(after["codes"]["stored"], [])
            self.assertFalse(after["codes"]["status"]["mil"])
            self.assertEqual(len(s.history()[0]["bledy"]["stored"]), len(codes))
            s.disconnect()
            self.assertEqual(len(s.trips()), 1)
            self.assertFalse(s.state()["connected"])

    def test_can(self):
        self.run_car("can", "WVWZZZ1KZ8W000000", "Volkswagen", ["P0171", "P0301"])

    def test_kwp(self):
        self.run_car("kwp", "W0L000000X0000000", "Opel", ["P0401", "P0670", "P0299", "P1234"])

    def test_link_lost(self):
        with tempfile.TemporaryDirectory() as d:
            s = Session(d)
            s.connect({"kind": "sim"})
            s.trip_start()
            def boom(*a): raise OSError("wyrwana wtyczka")
            s.sim.read = boom
            time.sleep(1)
            self.assertFalse(s.state()["connected"])
            self.assertIn("Utracono", s.state()["error"])
            self.assertIsNone(s.trip)

    def test_no_ignition(self):
        link = SimLink()
        real = link.answer
        link.answer = lambda c: "SEARCHING...\rUNABLE TO CONNECT" if c == "0100" else real(c)
        with self.assertRaisesRegex(ObdError, "zapłon"):
            Elm(link).start()

    def test_no_answer_is_not_no_errors(self):
        link = SimLink()
        real = link.obd
        link.obd = lambda r: [] if r[0] == 3 else real(r)
        e = Elm(link); e.start()
        self.assertIsNone(obd.read_codes(e, "03"))


if __name__ == "__main__":
    unittest.main()
