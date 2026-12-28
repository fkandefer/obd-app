// Rozpoznawanie marki po początku VIN. Tu będą dochodzić dodatki dla marek.
const WMI = {
  "Opel": "W0L W0V VXK",
  "Volkswagen": "WVW WVG WV1 WV2 3VW",
  "Audi": "WAU WUA TRU",
  "Skoda": "TMB",
  "Seat / Cupra": "VSS",
  "BMW": "WBA WBS WBY",
  "Mini": "WMW",
  "Mercedes-Benz": "WDB WDC WDD WDF W1K W1N W1V",
  "Ford": "WF0",
  "Renault": "VF1 VF2",
  "Dacia": "UU1",
  "Peugeot": "VF3 VR3",
  "Citroën": "VF7 VR7",
  "Fiat": "ZFA",
  "Alfa Romeo": "ZAR",
  "Lancia": "ZLA",
  "Toyota": "JTD JTE JTN JTM SB1 NMT VNK",
  "Lexus": "JTH JTJ",
  "Honda": "JHM SHH SHS",
  "Nissan": "SJN JN1 VSK",
  "Mazda": "JMZ",
  "Hyundai": "KMH TMA NLH",
  "Kia": "KNA KNE KND U5Y",
  "Volvo": "YV1 YV4",
  "Suzuki": "TSM JSA",
  "Subaru": "JF1 JF2",
  "Mitsubishi": "JMB",
  "Land Rover": "SAL",
  "Jaguar": "SAJ",
  "Porsche": "WP0 WP1",
  "Chevrolet": "KL1",
  "Smart": "WME",
  "Tesla": "5YJ LRW XP7"
};

export function brandOf(vin) {
  if (!vin) return null;
  const hit = Object.entries(WMI).find(([, codes]) => codes.split(' ').includes(vin.slice(0, 3)));
  return hit ? hit[0] : null;
}
