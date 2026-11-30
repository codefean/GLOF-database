"""Clean GLOF database v4.2 (.ods, one sheet per RGI region) into compact JSON for the dashboard."""
import json, re, math, sys
import pandas as pd

SRC = sys.argv[1]
OUT = sys.argv[2]

sheets = pd.read_excel(SRC, engine="odf", sheet_name=None, dtype=object)
frames = []
for name, df in sheets.items():
    df = df.iloc[2:].copy()          # row 0 = field description, row 1 = units / example
    df["sheet"] = name
    frames.append(df)
df = pd.concat(frames, ignore_index=True)
df = df[pd.to_numeric(df["Longitude"], errors="coerce").notna() & pd.to_numeric(df["Latitude"], errors="coerce").notna()]
df = df.reset_index(drop=True)


def s(v):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return ""
    if isinstance(v, pd.Timestamp):
        return v.strftime("%Y-%m-%d")
    t = str(v).strip()
    if t.lower() in ("nan", "na", "none", "nat"):
        return ""
    return re.sub(r"\s+", " ", t)


def num(v):
    t = s(v).replace(",", ".")
    if not t:
        return None
    m = re.fullmatch(r"[<>~≈]?\s*(-?\d+(?:\.\d+)?(?:[eE]-?\d+)?)", t)
    if not m:
        return None
    x = float(m.group(1))
    return x if math.isfinite(x) else None


def rnd(x, sig=4):
    if x is None:
        return None
    if x == 0:
        return 0
    return float(f"{x:.{sig}g}")


def date_str(v):
    if isinstance(v, (pd.Timestamp,)) or hasattr(v, "year") and hasattr(v, "month"):
        try:
            return pd.Timestamp(v).strftime("%Y-%m-%d")
        except Exception:
            pass
    t = s(v)
    if not t:
        return ""
    m = re.match(r"^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?", t)
    if not m:
        return ""
    y, mo, d = m.groups()
    out = y
    if mo:
        out += f"-{int(mo):02d}"
        if d:
            out += f"-{int(d):02d}"
    return out


def dam_type(t):
    t = s(t).lower()
    if not t or t == "unknown":
        return "unknown"
    if "volc" in t:
        return "volcanic"
    if "water pocket" in t:
        return "pocket"
    if "supra" in t:
        return "supraglacial"
    if t.startswith("ice") and "moraine" not in t:
        return "ice"
    if "moraine" in t:
        return "moraine"
    if "bedrock" in t:
        return "bedrock"
    if "ice" in t:
        return "ice"
    return "unknown"


def mech(t):
    t = s(t)
    tl = t.lower()
    if not t or tl == "unknown":
        return ""
    tl = tl.replace("tunnelling", "tunneling").replace("jokulhlaup", "jökulhlaup")
    return tl[0].upper() + tl[1:]


def flag(v):
    """x / number = yes, u = unknown, a = absent/no, blank = not reported."""
    t = s(v).lower()
    if not t:
        return 0
    if t in ("u", "unknown"):
        return 0
    if t in ("a", "0", "no"):
        return 0
    return 1


def count(v):
    x = num(v)
    return int(x) if x is not None and x >= 0 else None


REGION = {
 "RGI60_01_Alaska":"Alaska","RGI60_02_WesternCanadaUSA":"Western Canada & USA","RGI60_03_ArcticCanadaNorth":"Arctic Canada North",
 "RGI60_04_ArcticCanadaSouth":"Arctic Canada South","RGI60_05_GreenlandPeriphery":"Greenland","RGI60_06_Iceland":"Iceland",
 "RGI60_07_Svalbard":"Svalbard & Jan Mayen","RGI60_08_Scandinavia":"Scandinavia","RGI60_09_RussianArctic":"Russian Arctic",
 "RGI60_10_NorthAsia":"North Asia","RGI60_11_CentralEurope":"Central Europe","RGI60_12_CaucasusAndMiddleEast":"Caucasus & Middle East",
 "RGI60_13_CentralAsia":"Central Asia","RGI60_14_SouthAsiaWest":"South Asia West","RGI60_15_SouthAsiaEast":"South Asia East",
 "RGI60_16_LowLatitudes":"Low Latitudes","RGI60_17_SouthAndes":"Southern Andes","RGI60_18_NewZealand":"New Zealand",
 "RGI60_19_AntarcticAndSubantarct":"Antarctic & Subantarctic"}
D_COLS = ["D_buildings", "D_bridges", "D_roads_paths", "D_railroads", "D_utilities", "D_flood_protection", "D_environmental", "resettlement"]

refs, ref_idx = [], {}
lakes, lake_idx = [], {}
events = []

for _, r in df.iterrows():
    lon, lat = float(r["Longitude"]), float(r["Latitude"])
    glacier = s(r["Glacier"])
    lake = s(r["Lake"])
    key = (round(lon, 3), round(lat, 3), lake.lower() or glacier.lower())
    if key not in lake_idx:
        lake_idx[key] = len(lakes)
        lakes.append({
            "lake": lake, "glacier": glacier,
            "region": REGION.get(r["sheet"], s(r["Major_RGI_Region"])), "range": s(r["Mountain_range_Region"]),
            "country": s(r["Country"]), "river": s(r["River"]),
            "rgi": s(r["RGI_Glacier_Id"]), "rgiArea": rnd(num(r["RGI_Glacier_Area"])),
            "typeRaw": s(r["Lake_type"]), "type": dam_type(r["Lake_type"]),
            "lon": round(lon, 5), "lat": round(lat, 5),
        })
    li = lake_idx[key]
    L = lakes[li]
    if not L["river"] and s(r["River"]):
        L["river"] = s(r["River"])

    d, dmin, dmax = date_str(r["Date"]), date_str(r["Date_Min"]), date_str(r["Date_Max"])
    year = None
    for cand in (d, dmax, dmin):
        if cand:
            year = int(cand[:4])
            break

    ref = s(r["Reference"])
    ri = None
    if ref:
        if ref not in ref_idx:
            ref_idx[ref] = len(refs)
            refs.append(ref)
        ri = ref_idx[ref]

    dmg = [k for k in D_COLS if flag(r[k])]
    fat = count(r["reported_fatalities"])
    impacts = 1 if (flag(r["reported_impacts"]) or flag(r["economic_losses"]) or dmg or (fat or 0) > 0 or s(r["Impact_and_destruction"])) else 0

    e = {
        "l": li, "y": year, "d": d, "d0": dmin, "d1": dmax,
        "m": mech(r["Mechanism"]),
        "vl": rnd(num(r["Mean_Lake_Volume_VL"])), "v0": rnd(num(r["Mean_Flood_Volume_V0"])),
        "qp": rnd(num(r["Peak_discharge_Qp"])), "qpm": s(r["Qp_calculation"]).split(" – ")[0][:40],
        "ab": rnd(num(r["Lake_area_before"])), "aa": rnd(num(r["Lake_area_after"])),
        "sb": s(r["Satellite_before"]), "imp": impacts,
        "dmg": [k.replace("D_", "") for k in dmg],
        "fat": fat if fat is not None else (1 if flag(r["reported_fatalities"]) and fat is None else None),
        "it": s(r["Impact_and_destruction"]), "c": s(r["Further_comments"]),
        "r": ri, "fr": count(r["First_reference_found"]),
    }
    if e["fat"] == 1 and fat is None:
        e["fat"] = -1   # fatalities reported, number unknown
    events.append({k: v for k, v in e.items() if v not in (None, "", [], 0) or k in ("l", "imp")})

# drop impossible years
for e in events:
    if e.get("y") and not (1000 <= e["y"] <= 2026):
        e.pop("y")

# lake summaries
for i, L in enumerate(lakes):
    ev = [e for e in events if e["l"] == i]
    ys = [e["y"] for e in ev if e.get("y")]
    L["n"] = len(ev)
    L["y0"] = min(ys) if ys else None
    L["y1"] = max(ys) if ys else None
    L["imp"] = int(any(e["imp"] for e in ev))
    L["fat"] = sum(e["fat"] for e in ev if e.get("fat", 0) > 0)
    L["qp"] = max([e["qp"] for e in ev if e.get("qp")], default=None)
    L["v0"] = max([e["v0"] for e in ev if e.get("v0")], default=None)
    for k in ("rgiArea", "qp", "v0", "y0", "y1"):
        if L[k] is None:
            L.pop(k)
    if L["typeRaw"].lower() == L["type"]:
        L.pop("typeRaw")

json.dump(lakes, open(f"{OUT}/lakes.json", "w"), ensure_ascii=False, separators=(",", ":"))
json.dump(events, open(f"{OUT}/events.json", "w"), ensure_ascii=False, separators=(",", ":"))
json.dump(refs, open(f"{OUT}/refs.json", "w"), ensure_ascii=False, separators=(",", ":"))

# full cleaned table for download
full = df.drop(columns=["sheet"])
for c in full.columns:
    full[c] = full[c].map(lambda v: date_str(v) if isinstance(v, pd.Timestamp) else s(v))
full.to_csv(f"{OUT}/glofdatabase_v4.2.csv", index=False)

print("events", len(events), "lakes", len(lakes), "refs", len(refs))
print("with year", sum(1 for e in events if e.get("y")), "impacts", sum(e["imp"] for e in events))
print("fatalities", sum(e.get("fat", 0) for e in events if e.get("fat", 0) > 0))
from collections import Counter
print(Counter(L["type"] for L in lakes), Counter(L["region"] for L in lakes).most_common(20))
print("years", min(e["y"] for e in events if e.get("y")), max(e["y"] for e in events if e.get("y")))
print("countries", len(set(L["country"] for L in lakes)))
