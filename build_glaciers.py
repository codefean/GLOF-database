"""
Build per-region glacier outline files for the map from the Randolph Glacier Inventory 7.0.

Source: RGI 7.0 (NSIDC-0770), regional glacier files "RGI2000-v7.0-G-<nn>_<name>.zip"
  https://daacdata.apps.nsidc.org/pub/DATASETS/nsidc0770_rgi_v7/regional_files/RGI2000-v7.0-G/
  (free NASA Earthdata login needed). Cite: RGI 7.0 Consortium (2023), doi:10.5067/f6jmovy5navz

Usage (from this folder):
  pip install pyshp shapely
  python3 build_glaciers.py path/to/folder/with/the/zips      # zips or unzipped folders both work

For each region it keeps
  * every glacier with a name in RGI 7.0, and
  * every glacier of at least 0.5 km2 within 3 km of a lake in data/lakes.json (the GLOF lakes),
    named after the glacier in the GLOF database when RGI has no name.
Outlines are simplified (about 30 m) and rounded to 4 decimals to keep files small.
Writes data/glaciers/rgi7-<nn>_<name>.geojson and data/glaciers/index.json.
The map loads a region's file only when that region is in view.
"""
import io, json, math, os, re, sys, zipfile
import shapefile
from shapely.geometry import shape, mapping, Point
from shapely import set_precision

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else "."
OUT = os.path.join(HERE, "data", "glaciers")
os.makedirs(OUT, exist_ok=True)
lakes = json.load(open(os.path.join(HERE, "data", "lakes.json")))
NEAR_KM, MIN_AREA, TOL = 3.0, 0.5, 0.0003


def readers():
    """Yield (region_code, region_name, shapefile.Reader) for every RGI G shapefile or zip under SRC."""
    found = []
    for root, _, files in os.walk(SRC):
        for name in files:
            m = re.match(r"RGI2000-v7\.0-G-(\d\d)_([a-z_]+?)(\.shp|\.zip)$", name)
            if m:
                found.append((m.group(1), m.group(2), os.path.join(root, name), m.group(3)))
    for code, rname, path, ext in sorted(found):
        base = f"RGI2000-v7.0-G-{code}_{rname}"
        if ext == ".zip":
            z = zipfile.ZipFile(path)
            find = lambda e: next(n for n in z.namelist() if n.endswith(base + e))
            r = shapefile.Reader(shp=io.BytesIO(z.read(find(".shp"))), dbf=io.BytesIO(z.read(find(".dbf"))), shx=io.BytesIO(z.read(find(".shx"))), encoding="latin-1")
        else:
            stem = path[:-4]
            r = shapefile.Reader(shp=open(stem + ".shp", "rb"), dbf=open(stem + ".dbf", "rb"), shx=open(stem + ".shx", "rb"), encoding="latin-1")
        yield code, rname, r


CODE = re.compile(r"^[A-Z]{2}\d[A-Z0-9x]{5,}\?*$")
CODE_PREFIX = re.compile(r"^[A-Z]{2}\d[A-Z0-9x]{5,}\?*\s+")
STATES = {"AK", "WA", "OR", "MT", "ID", "WY", "CA", "CO", "NV", "UT", "BC", "AB", "YT", "NT"}
# RGI lost these accented letters (stored as "?"); restored only where the word is unambiguous
RESTORE = {"bah?a": "bahía", "br?gger": "brøgger", "casta?o": "castaño", "espol?n": "espolón", "ferp?cle": "ferpècle",
           "fr?as": "frías", "fr?o": "frío", "g?ssfeldt": "güssfeldt", "g?ssfeltd": "güssfeldt", "l?grimas": "lágrimas",
           "le?as": "leñas", "nordensj?lk": "nordenskjöld", "pabell?n": "pabellón", "peque?o": "pequeño", "r?o": "río",
           "salom?n": "salomón", "t?breen": "tåbreen", "t?nel": "túnel", "t?rtolas": "tórtolas", "tunuy?n": "tunuyán",
           "volc?n": "volcán"}
PARTICLES = {"de", "du", "des", "la", "le", "les", "del", "della", "delle", "dei", "di", "da", "von", "van", "of", "the", "and", "et", "y", "en"}
INVERTED = re.compile(r"^(.+?)\s+(glacier|gletscher|glaciar|ghiacciaio)\s+(de la|de l'|des|du|de|d'|del|della|di)\s*(?:[-–]\s*([NSEW]{1,2}|[IVX]+|\d+))?$", re.I)


def _restore(n):
    def rep(m):
        w = m.group(0); r = RESTORE.get(w.lower())
        if not r: return w
        return r.upper() if w.isupper() else (r[0].upper() + r[1:] if w[0].isupper() else r)
    return re.sub(r"[\w?]+", rep, n)


def _smart_case(n):
    """Title-case an ALL-CAPS name, keeping de/du/la/l'... lowercase inside the name."""
    words = n.title().split(" ")
    out = []
    for i, w in enumerate(words):
        lw = w.lower()
        if i > 0 and lw in PARTICLES:
            w = lw
        elif i > 0 and re.match(r"^[DdLl]'", w):
            w = w[0].lower() + w[1:]
        out.append(w)
    return " ".join(out)


def clean_name(n):
    """RGI names mix real names with inventory codes, 'S/N' (sin nombre) and numbers: keep only real names."""
    # RGI regions use different encodings: UTF-8 (most), Latin-1, and DOS CP850 (Central Europe, e.g. 0x81 = ü).
    # Names arrive decoded as Latin-1; recover the original bytes and pick the encoding that fits.
    try:
        b = (n or "").encode("latin-1")
        try:
            n = b.decode("utf-8")
        except UnicodeDecodeError:
            n = b.decode("cp850") if any(0x80 <= x <= 0x9F for x in b) else b.decode("latin-1")
    except UnicodeEncodeError:
        pass
    n = (n or "").replace("﻿", "").strip().rstrip(",").strip()
    n = re.sub(r"_\d+$", "", n)
    if re.match(r"^(RGI\d|G\d{6}[EW]\d{5}[NS])", n, re.I) or "glacier inventory" in n.lower():
        return ""
    n = CODE_PREFIX.sub("", n)
    n = _restore(n)
    n = re.sub(r"(?<=\w)\?+(?=\s|$|\))", "", n)      # trailing "?" = uncertain name in the source
    n = re.sub(r"(^|\s)\?+(?=\w)", r"\1", n).strip()
    if not n or CODE.match(n) or n.upper() in STATES or n.upper() in ("S/N", "SN", "N/A", "NONE", "UNNAMED") \
            or re.fullmatch(r"[\d\W_]*[^\W\d_]?", n) or len(n) < 3:
        return ""
    if n.isupper():
        n = _smart_case(n)
    m = INVERTED.match(n)                          # Swiss inventory order: "Dolent Glacier du" -> "Glacier du Dolent"
    if m:
        name, g, part, suf = m.groups()
        part = part.lower()
        n = f"{g[0].upper() + g[1:].lower()} {part}{'' if part.endswith(chr(39)) else ' '}{name}" + (f" ({suf.upper()})" if suf else "")
    return n


def near_lake(cx, cy, lakes_r):
    for L in lakes_r:
        if abs(cy - L["lat"]) * 111 < NEAR_KM + 30 and abs(cx - L["lon"]) * 111 * math.cos(math.radians(L["lat"])) < NEAR_KM + 30:
            yield L


done = set()
index_path = os.path.join(OUT, "index.json")
index = json.load(open(index_path)) if os.path.exists(index_path) else []
for code, rname, r in readers():
    if code in done:
        continue
    done.add(code)
    fields = [f[0] for f in r.fields[1:]]
    feats, xs, ys = [], [], []
    for sr in r.iterShapeRecords():
        a = dict(zip(fields, sr.record))
        name = clean_name(a.get("glac_name"))
        cx, cy, area = float(a["cenlon"]), float(a["cenlat"]), float(a["area_km2"])
        keep = bool(name)
        if not keep and area >= MIN_AREA:
            geom = None
            for L in near_lake(cx, cy, lakes):
                geom = geom or shape(sr.shape.__geo_interface__)
                d_km = geom.distance(Point(L["lon"], L["lat"])) * 111
                if d_km <= NEAR_KM:
                    g = L.get("glacier") or ""
                    name = clean_name(g) if not re.match(r"^(RGI|CN\d|n\d)", g or "") else ""
                    keep = True
                    break
        if not keep:
            continue
        geom = shape(sr.shape.__geo_interface__).simplify(TOL, preserve_topology=True)
        geom = set_precision(geom, 0.0001)
        if geom.is_empty:
            continue
        b = geom.bounds
        xs += [b[0], b[2]]; ys += [b[1], b[3]]
        feats.append({"type": "Feature", "properties": {"name": name, "rgi": a["rgi_id"], "area": round(area, 2)}, "geometry": mapping(geom)})
    if not feats:
        continue
    fname = f"rgi7-{code}_{rname}.geojson"
    with open(os.path.join(OUT, fname), "w") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, separators=(",", ":"))
    index = [g for g in index if g["id"] != code and not g["id"].startswith(code + "-") and code not in g["id"].split("-")]
    index.append({"id": code, "name": rname.replace("_", " ").title(), "file": fname,
                  "bbox": [round(min(xs), 2), round(min(ys), 2), round(max(xs), 2), round(max(ys), 2)], "count": len(feats)})
    print(f"{code} {rname}: {len(feats)} glaciers -> {fname} ({os.path.getsize(os.path.join(OUT, fname)) / 1e6:.1f} MB)")

json.dump(sorted(index, key=lambda g: g["id"]), open(index_path, "w"), indent=1)
print("index:", [g["id"] for g in index])
