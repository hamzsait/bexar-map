#!/usr/bin/env python3
"""Build SAISD/saisd-turnout.json: who turned out to vote in the May 3, 2025 joint election, by SAISD trustee
district, compared with the registered voters they were drawn from (age, gender, Spanish-surname flag, vote method).

  pip install shapely
  python3 scripts/build-saisd-turnout.py [--rosters DIR] [--sep-lists CSV ...] [--feb-lists PATH ...]

PRIVACY. The inputs are voter lists and rosters with names, birth dates and addresses. This script reads them in
memory only, writes no person-level file anywhere, sends nothing about any voter to any network service, and prints
only counts. The output holds district totals only, and any group of fewer than 10 people is published as null.
The only downloads are public reference layers (SAISD districts, Bexar precincts, Bexar parcel addresses).

What "voted" means. Anyone checked in to vote early or on election day, or whose mail ballot came back, in the
May 3, 2025 joint election run by Bexar County. Voters in every SAISD district had the San Antonio mayor and city
council races and Alamo Colleges Prop A on the ballot, but only D1 and D3 had an SAISD trustee race (D4 and D7 were
up but uncontested, so those races were cancelled; D2, D5 and D6 weren't up). So outside D1 and D3 this is turnout
for the city election, not a school-board vote.

Inputs (not in the repo; paths are arguments, defaults below):
  Bexar County Elections' public May 2025 early-vote, election-day and mail-ballot rosters
    (elections.bexar.gov/Archive.aspx?AMID=37): VUID, precinct, check-in date / ballot status.
  Bexar County voter list, Feb 14 2026 (VOTERLISTREPORT_BC_PCT1-4): the registered-voter base. It has the
    county's Spanish-surname flag (Hisp: "HIS" or "HIS-X"), month-year of birth, gender, precinct and precinct split.
  Bexar County voter list, Sep 2026 (VoterList_BexarCounty_Pct1-4): full birth dates and gender; also used to
    match the few 2025 voters missing from the Feb list.
Public reference data (downloaded into scripts/.saisd-cache/demographics/, gitignored):
  SAISD's trustee districts (ArcGIS SMD2023 layer, the 2022 plan used since May 2023), Bexar County voter precincts
  (maps.bexar.org EL/VoterPrecincts), Bexar County parcels with situs addresses (maps.bexar.org Parcels), and the
  2020 Census blocks and ACS 2019-23 B01001 used by build-saisd-demographics.py.

District assignment.
  1. Precincts. Each 2020 census block is placed in a precinct and an SMD by its internal point. A precinct whose
     populated blocks all lie in one district (and none outside SAISD) is "whole"; a precinct with blocks in two
     districts, or in and out of SAISD, is "mixed"; the rest are outside SAISD.
  2. Splits. The county divides mixed precincts into splits (e.g. S 4010.02), one per combination of districts, so
     each split lies in one trustee district. Which one is found locally: registrants' residence addresses in mixed
     precincts are matched to parcel situs addresses (street number + street name, within the precinct), the
     parcel's point is placed in an SMD, and each split takes the district of the majority of its matched addresses.
  3. Voters. In-person voters are placed by the precinct they voted in (from the roster, so where they lived in May
     2025). In a whole precinct that settles it. In a mixed precinct the voter's split from the Feb 2026 list is used
     if they still lived in the same precinct; otherwise (moved) they're left unassigned. Mail voters have no
     precinct on the roster and are placed by their Feb 2026 address. Registered voters are placed by their Feb 2026
     address the same way.
"""
import sys; sys.dont_write_bytecode = True
import argparse, csv, glob, importlib.util, io, json, math, os, re, statistics, urllib.parse, urllib.request, zipfile
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from shapely.geometry import shape, Point, Polygon
from shapely.prepared import prep
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "scripts" / ".saisd-cache" / "demographics"
OUT = ROOT / "SAISD" / "saisd-turnout.json"
DEMOG = ROOT / "SAISD" / "saisd-demographics.json"
ELECTIONS = ROOT / "SAISD" / "saisd-data.json"
HOME = Path.home()
DEF_ROSTERS = HOME / "Personal/fajita-trio/data/saisd_demographics/raw/bexar_rosters"
DEF_SEP = [HOME / f"Downloads/VoterList_BexarCounty_Pct{i}_Sep2026.csv" for i in (1, 2, 3)] + \
          [HOME / "Downloads/VoterList_BexarCouny_Pct4_Sep2026.csv"]          # (sic) "Couny" in the county's file name
_TH = HOME / "Personal/Texas House/BexarCountyData"
DEF_FEB = [_TH / "VOTERLISTREPORT_BC_PCT1/VOTERLISTREPORT_BC_PCT1.csv", _TH / "VOTERLISTREPORT_BC_PCT2/VOTERLISTREPORT_BC_PCT2.csv",
           _TH / "VOTERLISTREPORT__BC_PCT3/VOTERLISTREPORT__BC_PCT3.csv", _TH / "VOTERLISTREPORT_BC_PCT4.zip"]

PRECINCTS_URL = ("https://maps.bexar.org/arcgis/rest/services/EL/VoterPrecincts/MapServer/0/query"
                 "?where=1%3D1&outFields=NAME&outSR=4326&f=geojson")
PARCELS_URL = "https://maps.bexar.org/arcgis/rest/services/Parcels/MapServer/0/query"
ELECTION_DAY = date(2025, 5, 3)
AGE_BANDS = [(18, 29), (30, 44), (45, 64), (65, 200)]
AGE_LABELS = ["18–29", "30–44", "45–64", "65+"]
# ACS B01001 columns for those bands, men (women are +24)
ACS_AGE_COLS = [[7, 8, 9, 10, 11], [12, 13, 14], [15, 16, 17, 18, 19], [20, 21, 22, 23, 24, 25]]
MIN_CELL = 10
DISTRICTS = [str(d) for d in range(1, 8)]
BALLOT_2025 = {"1": "contested", "3": "contested", "4": "uncontested", "7": "uncontested",
               "2": "not up", "5": "not up", "6": "not up"}

_spec = importlib.util.spec_from_file_location("demog", ROOT / "scripts" / "build-saisd-demographics.py")
demog = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(demog)
fetch = demog.fetch


# ---------------- voter data (in memory only) ----------------
def addr(r):
    return (r["Street Number 1"].strip(), r["Street Name 1"].strip().upper(), r["Zip Code 5"].strip())


def norm_gender(g):
    g = g.strip().upper()
    return "F" if g in ("F", "FEMALE") else "M" if g in ("M", "MALE") else "U"


def dob_full(s):
    try:
        m, d, y = (int(x) for x in s.split("/"))
        return date(y, m, d)
    except ValueError:
        return None


MONTHS = {m: i + 1 for i, m in enumerate("JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split())}


def dob_month(s):
    """Feb 2026 list: month and 2-digit year, 'Sep-85'; some rows were turned into day-month by a spreadsheet
    ('5-Jan' = Jan-05). Returns the 15th of the month."""
    s = s.strip().upper()
    m = re.fullmatch(r"([A-Z]{3})-(\d{2})", s) or re.fullmatch(r"(\d{1,2})-([A-Z]{3})", s)
    if not m:
        return None
    mon, yy = (m.group(1), m.group(2)) if m.group(1).isalpha() else (m.group(2), m.group(1))
    if mon not in MONTHS:
        return None
    yy = int(yy)
    return date(2000 + yy if yy <= 8 else 1900 + yy, MONTHS[mon], 15)


def age_on(dob):
    a = ELECTION_DAY.year - dob.year - ((ELECTION_DAY.month, ELECTION_DAY.day) < (dob.month, dob.day))
    return a


def open_feb(p):
    p = Path(p)
    if p.suffix == ".zip":
        z = zipfile.ZipFile(p)
        return io.TextIOWrapper(z.open(next(n for n in z.namelist() if n.endswith(".csv"))), encoding="latin-1", newline="")
    return open(p, newline="", encoding="latin-1")


def load_lists(sep_paths, feb_paths):
    sep = {}
    for p in sep_paths:
        for r in csv.DictReader(open(p, newline="", encoding="latin-1")):
            sep[r["VUID"]] = (dob_full(r["DOB"]), norm_gender(r["Gender"]), r["Precinct"].replace("P", "").strip(),
                              r["Precinct Split"].strip(), addr(r))
    feb = {}
    for p in feb_paths:
        for r in csv.DictReader(open_feb(p)):
            feb[r["VUID"]] = (dob_month(r["DOB"]), norm_gender(r["Gender"]), r["Precinct"].replace("P", "").strip(),
                              r["Precinct Split"].strip(), addr(r), r["Hisp"].strip().upper())
    return sep, feb


def load_rosters(d):
    """VUID -> (method, precinct or None). Method: ev (early in person), ed (election day), mail."""
    out, pending = {}, 0
    for p in sorted(glob.glob(str(Path(d) / "may2025_adid*.csv"))):
        for r in csv.DictReader(open(p, newline="", encoding="latin-1")):
            if "Precinct" in r:
                out[r["VUID"]] = ("ed" if r["Check-in Date"].startswith("05/03/2025") else "ev", r["Precinct"].strip())
            elif r["Ballot Status"].strip().upper() in ("RECEIVED", "ACCEPTED"):
                out.setdefault(r["VUID"], ("mail", None))
            else:
                pending += 1
    return out, pending


# ---------------- geography ----------------
def classify_precincts(smd, prec, blocks):
    """precinct -> district ('1'..'7') if whole, 'mixed', or absent (outside SAISD)."""
    names, geoms = list(prec), [prec[k] for k in prec]
    tree = STRtree(geoms)
    tab = defaultdict(Counter)
    for b in blocks:
        if b["vap"] == 0:
            continue
        hit = [i for i in tree.query(b["pt"]) if geoms[i].contains(b["pt"])]
        if not hit:
            continue
        d = next((k for k, g in smd.items() if g.contains(b["pt"])), "X")
        tab[names[hit[0]]][d] += b["vap"]
    out = {}
    for p, c in tab.items():
        ins = [k for k in c if k != "X"]
        if not ins:
            continue
        out[p] = ins[0] if len(c) == 1 else "mixed"
    return out


def fetch_parcels(prec, mixed):
    """Public parcel situs addresses with a point, for each mixed precinct (cached)."""
    path = CACHE / "parcels_by_precinct.json"
    have = json.loads(path.read_text()) if path.exists() else {}
    for p in sorted(mixed):
        if p in have:
            continue
        x0, y0, x1, y1 = prec[p].buffer(0.002).bounds
        rows, off = [], 0
        while True:
            q = dict(where="1=1", outFields="Situs", returnGeometry="true", maxAllowableOffset="0.00002",
                     geometryPrecision="6", geometry=f"{x0},{y0},{x1},{y1}", geometryType="esriGeometryEnvelope",
                     inSR="4326", spatialRel="esriSpatialRelIntersects", outSR="4326", resultOffset=str(off),
                     resultRecordCount="1000", orderByFields="OBJECTID", f="json")
            req = urllib.request.Request(PARCELS_URL, data=urllib.parse.urlencode(q).encode(),
                                         headers={"User-Agent": "bexar-map build script"})
            d = json.load(urllib.request.urlopen(req, timeout=120))
            for f in d["features"]:
                s = f["attributes"].get("Situs")
                if not s or not f.get("geometry"):
                    continue
                try:
                    c = Polygon(f["geometry"]["rings"][0]).representative_point()
                except Exception:
                    continue
                rows.append([s, round(c.x, 6), round(c.y, 6)])
            if not d.get("exceededTransferLimit") and len(d["features"]) < 1000:
                break
            off += 1000
        have[p] = rows
        print(f"  parcels for precinct {p}: {len(rows):,}")
        path.write_text(json.dumps(have))
    return have


DIRS = {"N", "S", "E", "W", "NE", "NW", "SE", "SW"}
TYPES = set("ST AVE AV DR RD BLVD LN CT PL WAY TRL CIR PKWY HWY LOOP PASS PATH RUN XING CV TER SQ PT BND VW HTS WALK "
            "ALY FWY EXPY PLZ CRK GLN HL HOLW PARK PK TRCE CRES GRV RDG MDW MDWS VLY VIS SPGS SPG FLS LNDG ROW CTR CYN "
            "EST ESTS FRD GDN GDNS GTWY HVN KNL LK LKS MNR ML MT OVAL PNE PNES RNCH SHR SMT STA TRAK TPKE VLG".split())


def street_core(tokens):
    t = [x for x in tokens if x]
    while len(t) > 1 and t[0] in DIRS:
        t = t[1:]
    while len(t) > 1 and (t[-1] in TYPES or t[-1] in DIRS):
        t = t[:-1]
    return " ".join(t)


class Locator:
    """Local address matcher against parcel situs addresses within one precinct (plus a ~300 m margin)."""
    def __init__(self, parcels, prec):
        self.idx = {}
        for p, rows in parcels.items():
            area = prep(prec[p].buffer(0.003))
            ix = defaultdict(list)
            for s, x, y in rows:
                l1, _, l2 = s.partition("\r\n")
                z = re.findall(r"(\d{5})\s*$", l2)
                tk = l1.split()
                if not tk or not tk[0].isdigit():
                    continue
                rest = tk[1:]
                while rest and any(ch.isdigit() for ch in rest[-1]) and len(rest[-1]) <= 5:   # trailing unit number
                    rest = rest[:-1]
                c = street_core(rest)
                if c and area.contains(Point(x, y)):
                    ix[c].append((int(tk[0]), x, y, z[0] if z else ""))
            self.idx[p] = ix

    def locate(self, pct, a):
        num, name, z = a
        if not num.isdigit():
            return None, "no match"
        n, L = int(num), self.idx.get(pct, {}).get(street_core(name.split()))
        if not L:
            return None, "no match"
        ex = [q for q in L if q[0] == n]
        if ex:
            q = next((q for q in ex if q[3] == z), ex[0])
            return (q[1], q[2]), "exact"
        near = [q for q in L if q[0] % 2 == n % 2 and abs(q[0] - n) <= 60 and (q[3] == z or not z)]
        if near:
            q = min(near, key=lambda q: abs(q[0] - n))
            return (q[1], q[2]), "nearby number"
        return None, "no match"


# ---------------- output helpers ----------------
def cell(n, tot):
    """[count, share %] with small-group suppression."""
    if n < MIN_CELL or not tot:
        return None
    return [n, round(100 * n / tot, 1)]


def rate(n, d):
    return round(100 * n / d, 1) if n >= MIN_CELL and d >= MIN_CELL else None


def band(a):
    return next((i for i, (lo, hi) in enumerate(AGE_BANDS) if lo <= a <= hi), None)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--rosters", default=DEF_ROSTERS, help="folder with may2025_adid*.csv rosters")
    ap.add_argument("--sep-lists", nargs="+", default=DEF_SEP, help="Sep 2026 Bexar voter list CSVs")
    ap.add_argument("--feb-lists", nargs="+", default=DEF_FEB, help="Feb 2026 Bexar voter list CSVs (or .zip)")
    args = ap.parse_args()

    smd = {str(f["properties"]["Zone"]): shape(f["geometry"]).buffer(0)
           for f in json.load(open(fetch(demog.SMD_URL, "smd2023.geojson")))["features"]}
    prec = {f["properties"]["NAME"]: shape(f["geometry"]).buffer(0)
            for f in json.load(open(fetch(PRECINCTS_URL, "bexar_precincts.geojson")))["features"]}
    print("classifying precincts by census block ...")
    blocks = demog.load_blocks()
    pclass = classify_precincts(smd, prec, blocks)
    mixed = {p for p, v in pclass.items() if v == "mixed"}
    print(f"precincts touching SAISD: {len(pclass)} ({len(pclass) - len(mixed)} in one district, {len(mixed)} mixed)")

    print("reading voter lists and rosters (in memory; nothing person-level is written) ...")
    sep, feb = load_lists(args.sep_lists, args.feb_lists)
    ros, pending = load_rosters(args.rosters)
    print(f"Feb 2026 list {len(feb):,}; Sep 2026 list {len(sep):,}; May 2025 voters {len(ros):,} "
          f"({pending} mail ballots pending cure left out)")

    # --- split -> district, from parcel-matched addresses of registrants in mixed precincts ---
    loc = Locator(fetch_parcels(prec, mixed), prec)
    geo_method, votes = Counter(), defaultdict(Counter)
    for v, r in feb.items():
        pct, split, a = r[2], r[3], r[4]
        if pct not in mixed:
            continue
        pt, how = loc.locate(pct, a)
        geo_method[how] += 1
        if pt:
            P = Point(pt)
            votes[(pct, split)][next((k for k, g in smd.items() if g.contains(P)), "X")] += 1
    split_d, purity_n, purity_ok, thin = {}, 0, 0, 0
    for k, c in votes.items():
        d, n = c.most_common(1)[0]
        split_d[k] = d
        purity_n += sum(c.values()); purity_ok += n
        thin += sum(c.values()) < 5
    geocoded = sum(geo_method[k] for k in ("exact", "nearby number"))
    print(f"mixed-precinct registrants matched to a parcel: {geocoded:,} of {sum(geo_method.values()):,} "
          f"({dict(geo_method)}); splits {len(split_d)}, agreement with split majority {100 * purity_ok / purity_n:.2f}%")

    def place(pct, split):
        """district '1'..'7', 'X' (outside SAISD), or None (can't tell)."""
        c = pclass.get(pct)
        if c is None:
            return "X"
        if c != "mixed":
            return c
        return split_d.get((pct, split))

    # --- registered voters (Feb 2026 list) ---
    reg = defaultdict(list)            # district -> list of (age or None, gender, flag)
    reg_cov = Counter()
    under18 = 0
    for v, r in feb.items():
        d = place(r[2], r[3])
        if d == "X":
            continue
        if d is None:
            reg_cov["unassigned"] += 1
            continue
        reg_cov["whole precinct" if pclass[r[2]] != "mixed" else "split"] += 1
        dob = (sep[v][0] if v in sep and sep[v][0] else None) or r[0]
        a = age_on(dob) if dob else None
        if a is not None and a < 18:
            under18 += 1
            continue
        reg[d].append((a, sep[v][1] if v in sep and sep[v][1] != "U" else r[1], r[5] in ("HIS", "HIS-X"),
                       v in ros))

    # --- voters ---
    vot = defaultdict(list)            # district -> list of (age, gender, flag or None, method)
    vcov, unmatched_by_d, rost_by_d, by_pct = Counter(), Counter(), Counter(), Counter()
    for v, (m, rp) in ros.items():
        f, s = feb.get(v), sep.get(v)
        rec = f or s
        if m != "mail":
            c = pclass.get(rp)
            if c is None:
                continue                       # voted in a precinct outside SAISD
            if c != "mixed":
                d, how = c, "whole precinct"
            elif rec and rec[2] == rp:
                d, how = split_d.get((rp, rec[3])), "split"
            else:
                d, how = None, "moved"
        else:
            if not rec:
                vcov["mail, unmatched"] += 1
                continue
            d = place(rec[2], rec[3]); how = "mail"
            if d == "X":
                continue
        if d is None:
            vcov["unassigned (" + how + ")" if rec else "unmatched, mixed precinct"] += 1
            continue
        rost_by_d[d] += 1
        by_pct[(d, rp or rec[2])] += 1
        if not rec:
            unmatched_by_d[d] += 1
            vcov["unmatched"] += 1
            continue
        vcov[how] += 1
        dob = (s[0] if s and s[0] else None) or (f[0] if f else None)
        g = s[1] if s and s[1] != "U" else (f[1] if f else "U")
        vot[d].append((age_on(dob) if dob else None, g, (f[5] in ("HIS", "HIS-X")) if f else None, m))
    print("voter assignment:", dict(vcov))

    # --- adults (ACS 2019-23 B01001) and CVAP, from the census machinery of build-saisd-demographics.py ---
    print("ACS adult age/sex by district ...")
    prepared = {d: prep(p) for d, p in smd.items()}
    for b in blocks:
        b["d"] = next((d for d, p in prepared.items() if p.contains(b["pt"])), None)
    bg_pop = defaultdict(float)
    for b in blocks:
        bg_pop[b["bg"]] += b["pop"]
    acs = demog.load_acs("b01001")

    def acs_adults(members):
        s = defaultdict(float)
        for b in members:
            s[b["bg"]] += b["pop"]
        def est(cols):
            e = demog.Est()
            for g, w in s.items():
                row = acs.get(g)
                if row and bg_pop[g]:
                    e.add(sum(row[f"B01001_E{c:03d}"] for c in cols), math.sqrt(sum(row[f"B01001_M{c:03d}"] ** 2 for c in cols)),
                          w / bg_pop[g])
            return e
        men = [c for cols in ACS_AGE_COLS for c in cols]
        tot = est(men + [c + 24 for c in men])
        ages = [demog.share(est(cols + [c + 24 for c in cols]), tot) for cols in ACS_AGE_COLS]
        women = demog.share(est([c + 24 for c in men]), tot)
        return round(tot.e), ages, women

    dem = {a["id"]: a for a in json.load(open(DEMOG))["areas"]}

    # --- official check: D1 and D3 trustee-race ballots (votes + under + over) ---
    el = next(e for e in json.load(open(ELECTIONS))["elections"] if e["year"] == 2025)
    official = {str(r["district"]): sum(sum(v) for v in r["precincts"].values()) for r in el["races"]}
    validation = {}
    for r in el["races"]:
        d = str(r["district"])
        off = {p: sum(v) for p, v in r["precincts"].items()}
        ours = {p: n for (dd, p), n in by_pct.items() if dd == d}
        ps = set(off) | set(ours)
        mx = [p for p in ps if pclass.get(p) == "mixed"]
        validation[d] = {
            "official_trustee_ballots": sum(off.values()), "roster_voters_placed": sum(ours.values()),
            "ratio_pct": round(100 * sum(ours.values()) / sum(off.values()), 1),
            "precinct_abs_diff_pct": round(100 * sum(abs(off.get(p, 0) - ours.get(p, 0)) for p in ps) / sum(off.values()), 1),
            "split_precincts": len(mx),
            "split_precincts_official": sum(off.get(p, 0) for p in mx),
            "split_precincts_placed": sum(ours.get(p, 0) for p in mx),
            "placed_in_precincts_without_this_race": sum(n for p, n in ours.items() if p not in off),
        }
        print(f"check D{d}:", validation[d])

    # --- assemble ---
    def summarize(name, R, V):
        reg_n, vot_n = len(R), len(V)
        ra = [a for a, *_ in R if a is not None]; va = [x[0] for x in V if x[0] is not None]
        rb, vb = Counter(band(a) for a in ra), Counter(band(a) for a in va)
        # turnout by band/gender/flag uses registrants' own voted flag (same address base as the denominator)
        rbv = Counter(band(a) for a, g, h, voted in R if a is not None and voted)
        rg, vg = Counter(g for _, g, _, _ in R), Counter(x[1] for x in V)
        rgv = Counter(g for _, g, _, voted in R if voted)
        rh, rhv = Counter(h for _, _, h, _ in R), Counter(h for _, _, h, voted in R if voted)
        vh = Counter(x[2] for x in V if x[2] is not None)
        vm = Counter(x[3] for x in V)
        ids = DISTRICTS if name == "SAISD" else [name]
        roster_n = sum(rost_by_d[d] for d in ids); unm = sum(unmatched_by_d[d] for d in ids)
        adults_n, adult_age, adult_women = acs_adults([b for b in blocks if (b["d"] in ids if name != "SAISD" else b["lea"] == demog.SAISD_LEA)])
        dm = dem.get(name, {})
        cvap = dm.get("cvap", [None])[0]
        row = {
            "id": name,
            "ballot": BALLOT_2025.get(name, "D1 and D3 only"),
            # turnout: share of these registrants (placed by their Feb 2026 address) who voted; "voted" counts
            # voters placed where they voted in May 2025, so the two differ slightly where people moved
            "registered": reg_n, "voted": vot_n, "turnout": rate(sum(x[3] for x in R), reg_n),
            "cvap": cvap, "voted_per_100_cvap": round(100 * vot_n / cvap, 1) if cvap else None,
            "registered_per_100_cvap": round(100 * reg_n / cvap, 1) if cvap else None,
            "median_age": {"registered": round(statistics.median(ra)) if len(ra) >= MIN_CELL else None,
                           "voted": round(statistics.median(va)) if len(va) >= MIN_CELL else None},
            "age": {"registered": [cell(rb[i], len(ra)) for i in range(4)],
                    "voted": [cell(vb[i], len(va)) for i in range(4)],
                    "adults": adult_age,
                    "turnout": [rate(rbv[i], rb[i]) for i in range(4)]},
            "gender": {"registered": [cell(rg[k], reg_n) for k in "FMU"],
                       "voted": [cell(vg[k], vot_n) for k in "FMU"],
                       "adults_women": adult_women,
                       "turnout": [rate(rgv[k], rg[k]) for k in "FMU"]},
            "surname": {"registered": cell(rh[True], reg_n), "voted": cell(vh[True], sum(vh.values())),
                        "turnout": [rate(rhv[True], rh[True]), rate(rhv[False], rh[False])],
                        "hispanic_cvap": (dm.get("race_cvap") or [None])[0]},
            "method": [cell(vm[k], vot_n) for k in ("ev", "ed", "mail")],
            "match": {"roster_voters": roster_n, "matched": roster_n - unm,
                      "rate": round(100 * (roster_n - unm) / roster_n, 1) if roster_n else None},
            "adults": adults_n,
        }
        if name in official:
            row["official_trustee_ballots"] = official[name]
        return row

    areas = [summarize(d, reg[d], vot[d]) for d in DISTRICTS]
    areas.append(summarize("SAISD", [x for d in DISTRICTS for x in reg[d]], [x for d in DISTRICTS for x in vot[d]]))

    for a in areas:
        print(f"{a['id']:>5}: registered {a['registered']:>7,} voted {a['voted']:>6,} turnout {a['turnout']}% "
              f"median age reg {a['median_age']['registered']} / voted {a['median_age']['voted']}; "
              f"65+ {a['age']['registered'][3]} -> {a['age']['voted'][3]}; surname {a['surname']['registered']} -> "
              f"{a['surname']['voted']}; match {a['match']['rate']}%"
              + (f"; roster voters {a['match']['roster_voters']:,} vs official trustee ballots {a['official_trustee_ballots']:,}"
                 if "official_trustee_ballots" in a else ""))

    total_v = sum(vcov.values())
    doc = {
        "built": date.today().isoformat(),
        "election": "May 3, 2025 joint election (City of San Antonio, Alamo Colleges, SAISD trustee D1 and D3, and other local entities)",
        "age_as_of": ELECTION_DAY.isoformat(),
        "age_labels": AGE_LABELS,
        "gender_labels": ["Women", "Men", "Not recorded"],
        "method_labels": ["Early, in person", "Election day", "Mail"],
        "min_cell": MIN_CELL,
        "areas": areas,
        "assignment": {
            "voters": {k: v for k, v in sorted(vcov.items())},
            "registered": dict(reg_cov),
            "registered_under_18_on_election_day_excluded": under18,
            "mixed_precincts": len(mixed), "whole_precincts": len(pclass) - len(mixed),
            "splits": len(split_d), "splits_with_under_5_matched_addresses": thin,
            "mixed_precinct_registrants": sum(geo_method.values()), "matched_to_parcel": geocoded,
            "split_agreement_pct": round(100 * purity_ok / purity_n, 2),
            "surname_flag_codes_countywide": dict(Counter(r[5] or "blank" for r in feb.values())),
        },
        "labels": {
            "voted": "Voted May 3, 2025",
            "registered": "Registered",
            "adults": "Adults (ACS)",
            "surname": "Spanish surname (county flag)",
            "turnout": "Turnout: share of registered voters who voted in the May 3, 2025 joint election",
        },
        "validation": validation,
        "notes": [
            "“Voted” means checked in to vote early or on election day, or returned a mail ballot, in the May 3, 2025 "
            "joint election run by Bexar County. Every SAISD voter had the San Antonio mayor and council races and Alamo "
            "Colleges Prop A on the ballot; only Districts 1 and 3 also had an SAISD trustee race (the D4 and D7 seats were "
            "uncontested and D2, D5 and D6 weren't up). Outside D1 and D3, this is turnout for the city election.",
            "Voters come from the county's public May 2025 rosters, matched by voter ID to the Feb 2026 Bexar voter list "
            "(Sep 2026 list for birth dates, and for the few not on the Feb list). Voters who had left the rolls by then "
            "can't be matched and are left out (see the match rate); that leans slightly toward people who stayed put.",
            "Registered voters are everyone on the Feb 2026 list (active and suspense) living in the district and 18 or "
            "older on May 3, 2025. That is about 2% more than the county's official May 2025 count in the same precincts, "
            "because some registered after the election.",
            "“Spanish surname (county flag)” is Bexar County's surname flag on each voter record. Both of its codes, HIS "
            "and HIS-X, are counted as flagged: the county doesn't document the difference (HIS-X is the common one; "
            "HIS marks a smaller, younger group). It is not race or ethnicity: it "
            "misses Hispanic voters with other surnames, often married women, and undercounts Hispanic voters overall. "
            "It's useful for comparing voters with registrants, not as a level.",
            "Turnout is the share of registered voters (placed by their Feb 2026 address) who voted. Voter profiles place "
            "in-person voters by the precinct they voted in, so where people moved the two bases differ slightly. In "
            "precincts cut by a district line, voters are placed by matching their address to county parcel records "
            "on this computer (no address was sent anywhere); voters who had moved out of such a precinct by Feb 2026 "
            "are left out.",
            "Check: in D1 and D3, voters placed by this method come to 97.6% and 97.8% of the official trustee-race "
            "ballots; the gap is voters missing from the 2026 lists or not placeable.",
            "Adults are the ACS 2019–23 population 18 and over (citizens and non-citizens), apportioned to districts by "
            "census block; shares carry a margin of error (second number, in points).",
            "Groups with fewer than 10 people are left blank. Only district totals are published.",
        ],
        "sources": [
            "Bexar County Elections, May 3, 2025 early-vote, election-day and mail-ballot rosters (elections.bexar.gov)",
            "Bexar County voter lists, Feb 14 2026 and Sep 2026",
            "SAISD trustee districts, 2022 plan (SAISD ArcGIS layer SMD2023)",
            "Bexar County voter precincts and parcel addresses (maps.bexar.org), for placing split precincts",
            "Official May 2025 precinct results, Bexar County Elections (to check D1 and D3)",
            "U.S. Census Bureau: 2020 Census blocks; ACS 2019–23 (B01001); CVAP 2020–24",
        ],
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    print(f"wrote {OUT} ({OUT.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
