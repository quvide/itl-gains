"""Tech summary per chart from the libparity reading in a charts jsonl: per tech, its count and the 4-measure phrases it appears in.
tech = techs with >= 4 occurrences over >= 3 phrases, tech2 = the rest (both most frequent first),
tech_tip = "FS footswitch: 64 in 13 phrases; ..." (public/columns.js parses it)."""
import json, collections

CODES = ["XO", "FS", "SS", "BR", "BT", "DS", "HS", "SJ", "KS", "LX", "JA", "MD"]
NAMES = {"XO": "crossover", "FS": "footswitch", "SS": "sideswitch", "BR": "bracket", "BT": "bracket-tap", "DS": "doublestep", "HS": "holdswitch",
         "SJ": "stepjump", "KS": "kickswitch", "LX": "lateral crossover", "JA": "jack", "MD": "mine dodge"}

def tech_by_hash(jsonl):
    out = {}
    for line in open(jsonl):
        d = json.loads(line)
        if "error" in d: continue
        occ = collections.defaultdict(list)
        for r in d["rows"]:
            for t in r["t"]:
                if t in CODES: occ[t].append(r["b"])
        res = sorted(((t, len(bs), len({int(b // 16) for b in bs})) for t, bs in occ.items()), key=lambda x: -x[1])
        out[d["hash"]] = {"tech": ", ".join(t for t, n, p in res if n >= 4 and p >= 3),
                          "tech_tip": "; ".join(f"{t} {NAMES[t]}: {n} in {p} phrase{'s' if p > 1 else ''}" for t, n, p in res),
                          "tech2": ", ".join(t for t, n, p in res if not (n >= 4 and p >= 3))}
    return out
