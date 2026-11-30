"""Charts the population and content models leave out: no-CMOD charts and charts with Lua-type content.
A chart is excluded when the ITL chart list flags it isNoCmod, its #SUBTITLE says "no cmod" (Simply Love's rule; the chart list
lacks unlocks the fetching account cannot open), or its song folder has a .lua file, non-empty #FGCHANGES or #ATTACKS.
Scroll/speed/warp segments are kept: those charts' model residuals look like clean charts'.
Writes data/work/excluded_charts.csv (hash, pack, song, reasons); `reasons` also names #SPEEDS/#SCROLLS/#WARPS/negative BPMs found."""
import json, re
import pandas as pd
from config import SEASON, TRAIN, SONGS, EXCLUDED, charts_jsonl
from population import chart_list

def scan_song(d):
    reasons = set()
    if any(d.rglob("*.lua")): reasons.add("lua")
    for f in list(d.glob("*.ssc")) + list(d.glob("*.sm")):
        t = re.sub(r"//[^\n]*", "", f.read_text(encoding="utf-8", errors="replace"))
        m = re.search(r"#SUBTITLE:([^;]*);", t)
        if m and "no cmod" in m.group(1).lower(): reasons.add("subtitle_nocmod")
        for tag in ("FGCHANGES", "ATTACKS"):
            for m in re.finditer(r"#" + tag + r":([^;]*);", t):
                if m.group(1).strip(): reasons.add(tag.lower())
        for tag in ("SPEEDS", "SCROLLS"):
            for m in re.finditer(r"#" + tag + r":([^;]*);", t):
                for e in m.group(1).replace("\n", "").split(","):
                    p = e.strip().split("=")
                    try:
                        if len(p) >= 2 and abs(float(p[1]) - 1.0) > 1e-9: reasons.add(tag.lower())
                    except ValueError: reasons.add(tag.lower())
        for m in re.finditer(r"#WARPS:([^;]*);", t):
            if m.group(1).strip(): reasons.add("warps")
        for m in re.finditer(r"#BPMS:([^;]*);", t):
            if re.search(r"=\s*-", m.group(1)): reasons.add("negative_bpm")
        for m in re.finditer(r"#BGCHANGES:([^;]*);", t):
            if ".lua" in m.group(1).lower(): reasons.add("bgchanges_lua")
    return reasons

YEARS = (*TRAIN, SEASON)
records = {}
for y in YEARS:
    for line in open(charts_jsonl(y)):
        r = json.loads(line)
        if "hash" in r: records.setdefault((r["pack"], r["song"]), set()).add(r["hash"])
itl = {}
for y in YEARS:
    for c in chart_list(y).to_dict("records"):
        if c.get("isNoCmod"): itl.setdefault(c["hash"], set()).add(f"itl{y}_nocmod")
rows = []
for (pack, song), hashes in records.items():
    rs = scan_song(SONGS / pack / song)
    for h in hashes:
        r = rs | itl.get(h, set())
        if r: rows.append({"hash": h, "pack": pack, "song": song, "reasons": "|".join(sorted(r))})
done = {x["hash"] for x in rows}
rows += [{"hash": h, "pack": "", "song": "", "reasons": "|".join(sorted(r))} for h, r in itl.items() if h not in done]
scan = pd.DataFrame(rows, columns=["hash", "pack", "song", "reasons"]).drop_duplicates("hash")
ex = scan[scan.reasons.str.contains("nocmod|lua|fgchanges|attacks", regex=True)]
ex.to_csv(EXCLUDED, index=False)
print(f"excluded {len(ex)} charts:", ex.reasons.str.split("|").explode().value_counts().to_dict())
