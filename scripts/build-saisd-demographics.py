#!/usr/bin/env python3
"""Build SAISD/saisd-demographics.json: who lives in each SAISD trustee district (Census data).

  pip install shapely
  python3 scripts/build-saisd-demographics.py

Districts: SAISD's own published trustee districts (the plan adopted in 2022 and first used in May 2023),
from SAISD's public ArcGIS layer "SAISD 2023 Single Member Trustee Districts":
  services9.arcgis.com/Sp8EVAjQ9ywd5Niu/arcgis/rest/services/SMD2023/FeatureServer/0
The pre-2022 lines (2017-2021 elections) aren't published as GIS, so only the current plan is built.

Sources (downloaded into scripts/.saisd-cache/demographics/, gitignored; ~1 GB in total):
  2020 Census P.L. 94-171, Texas (tx2020.pl.zip): block counts of people, Hispanic origin and race,
    voting-age population, housing units. Exact counts (with Census disclosure-avoidance noise, which
    averages out at district size).
  Citizen voting-age population (CVAP) special tabulation, ACS 2020-2024 (CVAP_2020-2024_ACS_csv_files.zip,
    BlockGr.csv): eligible voters by Hispanic origin and race, by block group.
  ACS 2019-2023 5-year detailed tables, by block group (table-based summary file):
    B01001 age, B19001 household income, C17002 poverty, B15003 education, B25003 tenure,
    B25070 rent burden, C16002 limited-English households.

Method: each 2020 census block goes to the district containing its internal point. A block-group
estimate (CVAP, ACS) is split among the districts in proportion to the block group's 2020 population
in each (voting-age population for CVAP, occupied housing units for household tables, total population
for person tables). Margins of error use the Census Bureau's approximation formulas; they ignore
covariance, so treat them as a guide. Median income is interpolated from the summed income brackets.
"""
import csv, io, json, math, urllib.request, zipfile
from collections import defaultdict
from datetime import date
from pathlib import Path
from shapely.geometry import shape, Point, mapping
from shapely.prepared import prep

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "scripts" / ".saisd-cache" / "demographics"
OUT = ROOT / "SAISD" / "saisd-demographics.json"
ELECTIONS = ROOT / "SAISD" / "saisd-data.json"

SMD_URL = ("https://services9.arcgis.com/Sp8EVAjQ9ywd5Niu/arcgis/rest/services/SMD2023/FeatureServer/0/query"
           "?where=1%3D1&outFields=Zone&outSR=4326&f=geojson")
PL_URL = "https://www2.census.gov/programs-surveys/decennial/2020/data/01-Redistricting_File--PL_94-171/Texas/tx2020.pl.zip"
CVAP_URL = "https://www2.census.gov/programs-surveys/decennial/rdo/datasets/2024/2024-cvap/CVAP_2020-2024_ACS_csv_files.zip"
ACS_URL = "https://www2.census.gov/programs-surveys/acs/summary_file/2023/table-based-SF/data/5YRData/acsdt5y2023-{}.dat"
ACS_TABLES = ["b01001", "b19001", "c17002", "b15003", "b25003", "b25070", "c16002"]
COUNTY, SAISD_LEA = "029", "38730"  # Bexar County; SAISD's unified school district code


def fetch(url, name):
    p = CACHE / name
    if not p.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        print("downloading", url)
        req = urllib.request.Request(url, headers={"User-Agent": "bexar-map build script"})
        with urllib.request.urlopen(req, timeout=600) as r, open(p, "wb") as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)
    return p


# ---------------- 2020 Census blocks (P.L. 94-171) ----------------
GEO = ("FILEID STUSAB SUMLEV GEOVAR GEOCOMP CHARITER CIFSN LOGRECNO GEOID GEOCODE REGION DIVISION STATE STATENS "
       "COUNTY COUNTYCC COUNTYNS COUSUB COUSUBCC COUSUBNS SUBMCD SUBMCDCC SUBMCDNS ESTATE ESTATECC ESTATENS CONCIT "
       "CONCITCC CONCITNS PLACE PLACECC PLACENS TRACT BLKGRP BLOCK AIANHH AIHHTLI AIANHHFP AIANHHCC AIANHHNS AITS "
       "AITSFP AITSCC AITSNS TTRACT TBLKGRP ANRC ANRCCC ANRCNS CBSA MEMI CSA METDIV NECTA NMEMI CNECTA NECTADIV "
       "CBSAPCI NECTAPCI UA UATYPE UR CD116 CD118 CD119 CD120 CD121 SLDU18 SLDU22 SLDU24 SLDU26 SLDU28 SLDL18 "
       "SLDL22 SLDL24 SLDL26 SLDL28 VTD VTDI ZCTA SDELM SDSEC SDUNI PUMA AREALAND AREAWATR BASENAME NAME FUNCSTAT "
       "GCUNI POP100 HU100 INTPTLAT INTPTLON LSADC PARTFLAG UGA").split()


def load_blocks():
    z = zipfile.ZipFile(fetch(PL_URL, "tx2020.pl.zip"))
    geo = {}
    for line in io.TextIOWrapper(z.open("txgeo2020.pl"), encoding="latin-1"):
        r = line.rstrip("\n").split("|")
        if r[2] == "750" and r[14] == COUNTY:
            g = dict(zip(GEO, r))
            geo[g["LOGRECNO"]] = g
    seg = {}
    for fn in ("tx000012020.pl", "tx000022020.pl"):
        seg[fn] = {}
        for line in io.TextIOWrapper(z.open(fn), encoding="latin-1"):
            r = line.rstrip("\n").split("|")
            if r[4] in geo:
                seg[fn][r[4]] = r
    blocks = []
    for k, g in geo.items():
        a, b = seg["tx000012020.pl"][k], seg["tx000022020.pl"][k]
        P2 = lambda i: int(a[4 + 71 + i])                      # Hispanic or Latino, and not, by race (all ages)
        P4 = lambda i: int(b[4 + 71 + i])                      # same, 18 and over
        H1 = lambda i: int(b[4 + 71 + 73 + i])                 # occupancy status
        assert P2(1) == int(g["POP100"]) and H1(1) == int(g["HU100"]), k
        pop, vap = P2(1), P4(1)
        blocks.append({
            "geoid": g["GEOCODE"], "bg": g["GEOCODE"][:12], "lea": g["SDUNI"],
            "pt": Point(float(g["INTPTLON"]), float(g["INTPTLAT"])),
            "pop": pop, "vap": vap, "occ": H1(2),
            # Hispanic (any race), then non-Hispanic white, Black, Asian, and everyone else
            "race": [P2(2), P2(5), P2(6), P2(8), pop - P2(2) - P2(5) - P2(6) - P2(8)],
        })
    return blocks


# ---------------- block-group estimates ----------------
def load_cvap():
    LINES = {"Total": "tot", "Hispanic or Latino": "hisp", "White Alone": "nhw",
             "Black or African American Alone": "nhb", "Asian Alone": "nha"}
    z = zipfile.ZipFile(fetch(CVAP_URL, "cvap_2020_2024.zip"))
    name = next(n for n in z.namelist() if n.endswith("BlockGr.csv"))
    out = defaultdict(dict)
    for r in csv.DictReader(io.TextIOWrapper(z.open(name), encoding="latin-1")):
        g = r["geoid"]
        if g.startswith("1500000US48" + COUNTY) and r["lntitle"] in LINES:
            out[g[9:]][LINES[r["lntitle"]]] = (float(r["cvap_est"]), float(r["cvap_moe"]))
    return out


def load_acs(table):
    out = {}
    with open(fetch(ACS_URL.format(table), f"acsdt5y2023-{table}.dat")) as f:
        for r in csv.DictReader(f, delimiter="|"):
            if r["GEO_ID"].startswith("1500000US48" + COUNTY):
                out[r["GEO_ID"][9:]] = {k: float(v) if v not in ("", "null") else 0.0 for k, v in r.items() if k != "GEO_ID"}
    return out


class Est:
    """A summed estimate with an approximate MOE (90%)."""
    def __init__(self):
        self.e, self.v = 0.0, 0.0

    def add(self, e, m, s):
        self.e += e * s
        self.v += (m * s) ** 2

    @property
    def m(self):
        return math.sqrt(self.v)


def share(num, den):
    """Percent and its MOE in points (Census proportion formula; ratio formula if the radicand is negative)."""
    if den.e <= 0:
        return None
    p = num.e / den.e
    rad = num.v - p * p * den.v
    if rad < 0:
        rad = num.v + p * p * den.v
    return [round(100 * p, 1), round(100 * math.sqrt(rad) / den.e, 1)]


INCOME_EDGES = [0, 10000, 15000, 20000, 25000, 30000, 35000, 40000, 45000, 50000, 60000, 75000,
                100000, 125000, 150000, 200000]


def median_income(counts):
    tot = sum(counts)
    half, run = tot / 2, 0.0
    for i, c in enumerate(counts):
        if run + c >= half and c > 0:
            lo = INCOME_EDGES[i]
            if i == len(counts) - 1:
                return lo  # open-ended top bracket
            hi = INCOME_EDGES[i + 1]
            return lo + (hi - lo) * (half - run) / c
        run += c
    return None


def main():
    smd = json.load(open(fetch(SMD_URL, "smd2023.geojson")))
    polys = {str(f["properties"]["Zone"]): shape(f["geometry"]).buffer(0) for f in smd["features"]}
    prepared = {d: prep(p) for d, p in polys.items()}
    print("districts:", sorted(polys))

    blocks = load_blocks()
    for b in blocks:
        b["d"] = next((d for d, p in prepared.items() if p.contains(b["pt"])), None)
    in_lea = [b for b in blocks if b["lea"] == SAISD_LEA]
    lost = [b for b in in_lea if b["d"] is None]
    extra = [b for b in blocks if b["d"] and b["lea"] != SAISD_LEA]
    print(f"SAISD blocks {len(in_lea)} pop {sum(b['pop'] for b in in_lea):,}; "
          f"not in any district: {len(lost)} blocks, pop {sum(b['pop'] for b in lost):,}; "
          f"in a district but outside SAISD: {len(extra)} blocks, pop {sum(b['pop'] for b in extra):,}")

    areas = {d: [b for b in blocks if b["d"] == d] for d in sorted(polys)}
    areas["SAISD"] = in_lea
    areas["Bexar"] = blocks

    # block-group weights, per area
    bg_tot = {k: defaultdict(float) for k in ("pop", "vap", "occ")}
    for b in blocks:
        for k in bg_tot:
            bg_tot[k][b["bg"]] += b[k]

    def bg_shares(members, key):
        s = defaultdict(float)
        for b in members:
            s[b["bg"]] += b[key]
        return {g: v / bg_tot[key][g] for g, v in s.items() if bg_tot[key][g] > 0}

    cvap = load_cvap()
    acs = {t: load_acs(t) for t in ACS_TABLES}

    def acs_sum(members, table, key, cols):
        """Sum the given columns (E/M pairs) of an ACS table over the area."""
        est = Est()
        for g, s in bg_shares(members, key).items():
            row = acs[table].get(g)
            if not row:
                continue
            e = sum(row[f"{table.upper()}_E{c:03d}"] for c in cols)
            m = math.sqrt(sum(row[f"{table.upper()}_M{c:03d}"] ** 2 for c in cols))
            est.add(e, m, s)
        return est

    out = []
    for name, members in areas.items():
        pop = sum(b["pop"] for b in members)
        vap = sum(b["vap"] for b in members)
        race = [sum(b["race"][i] for b in members) for i in range(5)]
        # eligible voters (CVAP) by Hispanic origin/race
        c = {k: Est() for k in ("tot", "hisp", "nhw", "nhb", "nha")}
        for g, s in bg_shares(members, "vap").items():
            for k, (e, m) in cvap.get(g, {}).items():
                c[k].add(e, m, s)
        other = Est()
        other.e = c["tot"].e - c["hisp"].e - c["nhw"].e - c["nhb"].e - c["nha"].e
        other.v = c["tot"].v + c["hisp"].v + c["nhw"].v + c["nhb"].v + c["nha"].v
        # income brackets
        brackets = []
        for col in range(2, 18):
            brackets.append(acs_sum(members, "b19001", "occ", [col]).e)
        hh = acs_sum(members, "b19001", "occ", [1])
        rent_tot = acs_sum(members, "b25070", "occ", [1])
        rent_nc = acs_sum(members, "b25070", "occ", [11])
        rent_den = Est(); rent_den.e = rent_tot.e - rent_nc.e; rent_den.v = rent_tot.v + rent_nc.v
        row = {
            "id": name,
            "pop": pop, "vap": vap, "households": round(hh.e),
            "race_pop": race,
            "cvap": [round(c["tot"].e), round(c["tot"].m)],
            "race_cvap": [share(c[k], c["tot"]) for k in ("hisp", "nhw", "nhb", "nha")] + [share(other, c["tot"])],
            "under18": round(100 * (pop - vap) / pop, 1) if pop else None,
            "age65": share(acs_sum(members, "b01001", "pop", list(range(20, 26)) + list(range(44, 50))),
                           acs_sum(members, "b01001", "pop", [1])),
            "median_income": round(median_income(brackets) or 0, -2),
            "poverty": share(acs_sum(members, "c17002", "pop", [2, 3]), acs_sum(members, "c17002", "pop", [1])),
            "bachelors": share(acs_sum(members, "b15003", "pop", [22, 23, 24, 25]), acs_sum(members, "b15003", "pop", [1])),
            "renters": share(acs_sum(members, "b25003", "occ", [3]), acs_sum(members, "b25003", "occ", [1])),
            "rent_burden": share(acs_sum(members, "b25070", "occ", [7, 8, 9, 10]), rent_den),
            "limited_english": share(acs_sum(members, "c16002", "occ", [4, 7, 10, 13]), acs_sum(members, "c16002", "occ", [1])),
        }
        out.append(row)
        print(f"{name:>6}: pop {pop:>9,} CVAP {row['cvap'][0]:>9,}±{row['cvap'][1]:,} "
              f"Hisp {100*race[0]/pop:5.1f}% / CVAP {row['race_cvap'][0]} income ${row['median_income']:,.0f} "
              f"poverty {row['poverty']} renters {row['renters']} BA {row['bachelors']} LEP {row['limited_english']} 65+ {row['age65']}")

    # Check: do the 2023/2025 races' votes fall inside the matching official district?
    el = json.load(open(ELECTIONS))
    for e in el["elections"]:
        if e["year"] < 2023:
            continue
        feats = {f["properties"]["p"]: shape(f["geometry"]) for f in el["vintages"][e["vintage"]]["features"]}
        for rc in e["races"]:
            inside = tot = 0
            for p, v in rc["precincts"].items():
                n = sum(v[:-2])
                tot += n
                if p in feats and polys[str(rc["district"])].contains(feats[p].representative_point()):
                    inside += n
            print(f"check {e['year']} D{rc['district']}: {100 * inside / tot:.1f}% of votes from precincts inside the official district")

    doc = {
        "built": date.today().isoformat(),
        "plan": "Trustee districts adopted by SAISD in 2022, used since the May 2023 election",
        "race_labels": ["Hispanic or Latino", "White", "Black", "Asian", "Other or multiracial"],
        "areas": out,
        "outlines": {d: mapping(p.simplify(0.0003, preserve_topology=True)) for d, p in polys.items()},
        "labels": {d: [p.representative_point().x, p.representative_point().y] for d, p in polys.items()},
    }
    # round coordinates
    def rnd(o):
        if isinstance(o, float):
            return round(o, 5)
        if isinstance(o, (list, tuple)):
            return [rnd(x) for x in o]
        if isinstance(o, dict):
            return {k: rnd(v) for k, v in o.items()}
        return o
    doc["outlines"] = rnd(doc["outlines"])
    doc["labels"] = rnd(doc["labels"])
    OUT.write_text(json.dumps(doc, separators=(",", ":")))
    print(f"wrote {OUT} ({OUT.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
