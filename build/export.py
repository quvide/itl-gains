"""Writes the site's data: public/data/model.json (charts with difficulty, point split, tech, bpm (the BPM under most notes) and
its range bpmr over the notes, and chart factors z; model constants;
leaderboard) and public/data/p/<id>.json (one entrant's scores: chart index, ex*10000, points, passes, lastImproved day, clear, grade).
Inputs: data/itl/<SEASON>, data/work (features, exclusions, pPSD, charts jsonl)."""
import json
import numpy as np, pandas as pd
from config import SEASON, ITL, WORK, SITE as OUT, EXCLUDED, PSD, charts_jsonl, features_csv
from population import transform, chart_list, entrant_files, PRIOR_SD_DELTA
from population_floor import player_fit
from population_joint import fit_joint
from stream import stream_by_hash
from tech import tech_by_hash

feat = pd.read_csv(features_csv(SEASON)).drop_duplicates("hash").set_index("hash")
exr = pd.read_csv(EXCLUDED).set_index("hash").reasons
cl = chart_list(SEASON)
# patched charts are re-hashed by ITL: a chart also answers to its original hash
cl = pd.concat([cl, cl[cl.hashOriginal.notna() & ~cl.hashOriginal.isin(cl.hash)].assign(hash=lambda d: d.hashOriginal)]) if "hashOriginal" in cl else cl
cl = cl.drop_duplicates("hash").set_index("hash")
rate = pd.read_csv(PSD).set_index("hash")
tech = tech_by_hash(charts_jsonl(SEASON))
streams = stream_by_hash(charts_jsonl(SEASON))
TECHS = ["XO", "FS", "SS", "JA", "BR", "DS", "HS", "JU", "BT", "SJ", "KS", "LX", "MD"]

rows, entrants = [], {}
for f in entrant_files(SEASON):
    d = json.load(open(f)); d = d.get("data", d); e = d["entrant"]; entrants[e["id"]] = e
    for s in d["topScores"]:
        rows.append({"player": e["id"], "item": s["chartHash"], "ex": s["ex"] / 10000.0, "pts": s["points"], "passes": s["totalPasses"],
                     "improved": s["lastImproved"], "ex_raw": s["ex"], "clear": s["clearType"], "grade": s.get("grade") or 0})
allsc = pd.DataFrame(rows)
allsc = allsc[allsc.item.isin(feat.index)].copy()
allsc["improved"] = pd.to_datetime(allsc.improved, utc=True)
T0 = allsc.improved.min()
t = (allsc.improved - T0).dt.total_seconds() / (365.25 * 86400); TMEAN = float(t.mean())
allsc["t"] = t - TMEAN; allsc["x"] = np.log2(allsc.passes.clip(lower=1)); allsc["y"] = transform(allsc.ex)
snap = allsc.improved.max()

def num(x): return int(x) if float(x).is_integer() else round(float(x), 1)
def fcurve(ex): return (40.0 ** (np.clip(ex, 0, 1) * 100 / 40) - 1) / (40.0 ** 2.5 - 1)

charts = pd.DataFrame(index=feat.index)
charts["title"] = feat.title.str.replace("\u200b", "", regex=False).str.replace(r"^\[\d+\] \[\d+\] ", "", regex=True)
charts["meter"] = feat.meter.astype(int); charts["song"] = feat.song
DIFF = r" \((Beginner|Easy|Medium|Hard)\)$"
charts["diff"] = charts.title.str.extract(DIFF, expand=False).fillna("Challenge")
charts["title"] = charts.title.str.replace(DIFF, "", regex=True).str.replace(r"\\(.)", r"\1", regex=True)
charts.loc[charts.index.isin(cl.index), "diff"] = cl.difficulty.reindex(charts.index[charts.index.isin(cl.index)])
charts["subtitle"] = cl.subtitle.reindex(charts.index).fillna("")
charts["unlock"] = feat.pack.str.contains("Unlocks")
charts["Pp"] = cl.pointsPassing.reindex(charts.index); charts["Ps"] = cl.pointsScoring.reindex(charts.index)
for h, g in allsc[allsc.item.isin(charts.index[charts.Pp.isna()])].groupby("item"):
    X = np.c_[np.ones(len(g)), fcurve(g.ex.to_numpy())]
    if len(g) >= 5 and X[:, 1].std() > 0.02:
        pp, ps = np.linalg.lstsq(X, g.pts.to_numpy(float), rcond=None)[0]
    else:
        tot = np.median(g.pts / (0.3994 + 0.6006 * X[:, 1])); pp, ps = 0.3994 * tot, 0.6006 * tot
    charts.loc[h, ["Pp", "Ps"]] = [pp, ps]

m = fit_joint(allsc, exclude=set(exr.index))
Z = (m["V"] - m["V"].mean()) / m["V"].std()
s2, gamma = m["s2"], m["gamma"]
charts["n"] = allsc.groupby("item").size().reindex(charts.index).fillna(0).astype(int)
charts["beta_meas"] = m["beta"].reindex(charts.index)
charts["block_est"] = rate.block_est.reindex(charts.index)
ok = charts[(charts.n >= 30) & charts.beta_meas.notna() & charts.block_est.notna()]
a, b = np.polyfit(ok.block_est, ok.beta_meas, 1); prior_var = np.var(ok.beta_meas - (a * ok.block_est + b))
prior = a * charts.block_est + b
w = (1 / prior_var) / (1 / prior_var + charts.n / s2)
charts["beta"] = np.where(charts.beta_meas.isna(), prior, np.where(prior.isna(), charts.beta_meas, w * prior + (1 - w) * charts.beta_meas.fillna(0)))
ok = charts[(charts.n >= 30) & charts.block_est.notna()]
charts["psd"] = np.polyval(np.polyfit(ok.beta, ok.block_est, 1), charts.beta)

charts = charts.sort_values(["meter", "unlock", "title"])
idx = {h: i for i, h in enumerate(charts.index)}
out_charts = []
for h, c in charts.iterrows():
    tc = tech.get(h, {})
    out_charts.append({"hash": h, "title": c.title, "subtitle": c.subtitle, "diff": c["diff"], "song": c.song, "meter": int(c.meter), "unlock": bool(c.unlock),
                       "chartId": int(cl.id[h]) if h in cl.index else None,
                       "nocmod": bool(cl.isNoCmod.get(h, False)) if h in cl.index else bool(h in exr.index and "subtitle_nocmod" in exr[h]),
                       "gimmick": bool(h in exr.index and any(k in exr[h] for k in ("lua", "attacks", "fgchanges"))),
                       "excluded": bool(h in exr.index),
                       "Pp": round(float(c.Pp), 3), "Ps": round(float(c.Ps), 3), "beta": round(float(c.beta), 6), "psd": round(float(c.psd), 2),
                       "n": int(c.n),
                       "tech": tc.get("tech", ""), "tech_tip": tc.get("tech_tip", ""), "tech2": tc.get("tech2", ""),
                       "tpm": [round(float(feat.at[h, f"tech_{t}_pm"]), 2) for t in TECHS],
                       "stream": streams[h][0], "bd": streams[h][1], "se": streams[h][2], "sb": streams[h][3], "rhy": round(float(feat.at[h, "rhythm_ioi_entropy"]), 3),
                       "bpm": num(feat.at[h, "tempo_bpm_mode"]), "bpmr": [num(feat.at[h, "tempo_bpm_min"]), num(feat.at[h, "tempo_bpm_max"])],
                       "z": [round(float(v), 4) for v in (Z.loc[h] if h in Z.index else np.zeros(m["k"]))]})

lb = json.load(open(ITL / str(SEASON) / "leaderboard.json")); lb = lb["data"]["leaderboard"] if isinstance(lb, dict) else lb
lbs = sorted(lb, key=lambda e: -e["rankingPoints"])
played = set(allsc.player.unique())
leaderboard = [[e["id"], e["name"], e["rankingPoints"], e["songPoints"], e["exPoints"], 1 if e["id"] in played else 0,
                e.get("profileImg") or "", e.get("regionName") or "", entrants.get(e["id"], {}).get("title") or ""] for e in lbs]

model = {"snapshot": snap.isoformat(), "t0": T0.isoformat(), "tmean": TMEAN, "gamma": gamma, "s2": s2, "floor": m["c"], "kappa": m["kappa"], "spread": {"knots": m["knots"], "ls": m["ls"]}, "prior_sd_delta": PRIOR_SD_DELTA, "profile": m["k"],
         "rho": 0.45, "topn": 75, "slots": {str(k): v for k, v in {7: 5, 8: 5, 9: 5, 10: 5, 11: 5, 12: 4, 13: 3, 14: 2, 15: 1}.items()},
         "charts": out_charts, "leaderboard": leaderboard,
         "lb_cols": ["id", "name", "rankingPoints", "songPoints", "exPoints", "hasScores", "img", "region", "title"], "tpm_cols": TECHS}
OUT.mkdir(parents=True, exist_ok=True); (OUT / "p").mkdir(exist_ok=True)
json.dump(model, open(OUT / "model.json", "w"), ensure_ascii=False, separators=(",", ":"))

day0 = T0
pidx, pids = pd.factorize(allsc.player)
th, de, _ = player_fit(pidx, len(pids), allsc.y.to_numpy(), allsc.t.to_numpy(), allsc.x.to_numpy(), charts.beta.reindex(allsc.item).to_numpy(), gamma, m["s"], m["c"], m["kappa"], ls=np.array(m["ls"]))
fitted = {int(p): [float(a), float(b)] for p, a, b in zip(pids, th, de)}
check = {}
for pid, g in allsc.groupby("player"):
    sc = [[idx[r.item], int(r.ex_raw), int(r.pts), int(r.passes), round((r.improved - day0).total_seconds() / 86400, 4), int(r.clear), int(r.grade)] for r in g.itertuples()]
    json.dump({"id": int(pid), "day0": day0.isoformat(), "scores": sc}, open(OUT / "p" / f"{pid}.json", "w"), separators=(",", ":"))
    check[int(pid)] = fitted[int(pid)]
json.dump(check, open(WORK / "fit_check.json", "w"))
print(f"{len(out_charts)} charts, {len(check)} entrants with scores, {len(leaderboard)} on the leaderboard; gamma {gamma:.4f} s2 {s2:.4f} snapshot {snap}; floor y {m['c']} kappa {m['kappa']:.3f} fit iters {m['iters']}")
