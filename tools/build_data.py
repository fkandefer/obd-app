"""Buduje data/*.json z repo Caruspex (MIT): python3 tools/build_data.py ŚCIEŻKA_DO_CARUSPEX

Nasze krótsze opisy z js/dtc.js mają w apce pierwszeństwo. Pomijane są kody bez potwierdzonego źródła
oraz sterowniki, których Caruspex nie odpytuje (kolumna scan) albo które mogą włączyć alarm (kolumna alarm).
"""
import csv, glob, json, re, sys
from pathlib import Path

SRC, OUT = Path(sys.argv[1]), Path(__file__).resolve().parent.parent / "data"
pl = {}
for f in (SRC / "translations/pl").glob("*.json"):
    pl.update(json.loads(f.read_text("utf-8")))
by_both, by_en = {}, {}
for f in (SRC / "translations/source").glob("*.json"):
    for r in json.loads(f.read_text("utf-8")):
        if r["id"] not in pl:
            continue
        full = [r["de"], r["en"], pl[r["id"]]]
        parts = [x if isinstance(x, list) else x.split("\n") for x in full]  # listy porad: wiersz po wierszu
        rows = list(zip(*parts)) if len({len(x) for x in parts}) == 1 else []
        if not any(isinstance(x, list) for x in full):
            rows.append(tuple(full))
        for de, en, text in rows:
            by_both[(de, en)] = text
            by_en.setdefault(en, text)
missing = set()


def tr(de, en):
    text = by_both.get((de, en)) or by_en.get(en)
    if text is None:
        missing.add(en)
        return en
    return text


d = json.loads((SRC / "app/src/api/mock/data/dtc.json").read_text("utf-8"))
brands = json.loads((SRC / "app/src/api/mock/data/dtc-brands.json").read_text("utf-8"))["families"]


def compose(what, args, how, lead):
    part = tr(*d["phrases"][what])
    vals = args.split("|") if args else []
    part = re.sub(r"%([1-9])", lambda m: vals[int(m[1]) - 1] if int(m[1]) <= len(vals) else m[0], part)
    if how < 0:
        return part
    fault = tr(*d["phrases"][how])
    return f"{fault}: {part}" if lead else f"{part} - {fault}"


# kod: [opis, waga 0-4, numer porady albo -1]
codes = {r[0]: [tr(r[1], r[2]), r[3], r[5]] for r in d["codes"]}
codes.update({r[0]: [compose(*r[1:5]), r[6], r[8]] for r in d["composed"]})
details = [[tr(a, b), [tr(x, y) for x, y in zip(c1, c2)], [tr(x, y) for x, y in zip(k1, k2)]]
           for a, b, c1, c2, k1, k2, _ in d["details"]]
rs = (SRC / "crates/caruspex-data/src/failure_types.rs").read_text("utf-8").split("#[cfg(test)]")[0]
types = {h.upper(): tr(de, en) for h, de, en in
         re.findall(r'ft\(\s*0x([0-9A-Fa-f]{2}),\s*"((?:[^"\\]|\\.)*)",\s*"((?:[^"\\]|\\.)*)",?\s*\)', rs)}

own = {}
for fam in brands:
    table = {}
    for r in fam[4]:
        if len(r) == 8 and r[7]:
            continue  # bez źródła
        table[r[0]] = [compose(r[8], r[9], r[10], r[11]) if len(r) > 8 else tr(r[1], r[2]), r[3], r[5]]
    if table:
        own[fam[0]] = table

units = {}
for f in sorted(glob.glob(str(SRC / "data/ecus/*.csv"))):
    lines = [l for l in Path(f).read_text("utf-8").splitlines() if l.strip() and not l.startswith("#")]
    for r in csv.DictReader(lines):
        if r.get("scan") == "no" or r.get("alarm") == "yes":
            continue
        units.setdefault(r["family"], []).append(
            [r["kind"], r["request"], r["response"], r["bits"], tr(r["name_de"], r["name_en"])])

OUT.mkdir(exist_ok=True)
for name, data in {"dtc": {"codes": codes, "details": details, "types": types}, "brand-dtc": own, "units": units}.items():
    (OUT / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True), "utf-8")
print("kody", len(codes), "| kody marek", sum(map(len, own.values())), "| porady", len(details), "| typy", len(types),
      "| sterowniki", sum(map(len, units.values())), "| bez tłumaczenia", len(missing), sorted(missing)[:8])
