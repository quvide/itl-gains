"""Base population model on ITL best scores, y = -ln(1 - EX):
  y_ij = theta_i + delta_i * t_ij + beta_j + gamma * log2(passes_ij)
theta skill, delta its linear drift over the season (t = date of the best score in years, season-centred; ridge with prior sd
PRIOR_SD_DELTA), beta the chart's difficulty at the first pass. population_floor.py and population_joint.py build on fit().
  load(year, excluded)  one season's singles scores and chart table from data/itl/<year> and the season's chart features"""
import glob, json
import numpy as np, pandas as pd
from config import ITL, features_csv

PRIOR_SD_DELTA = 0.5

def transform(ex): return -np.log1p(-np.clip(ex, 0.0, 0.9995))

def chart_list(year):
    """data/itl/<year>/chart_list.json ({"data": [...]} as /api/chart/list returns it, or a bare list), empty when absent"""
    f = ITL / str(year) / "chart_list.json"
    if not f.exists(): return pd.DataFrame(columns=["hash", "hashOriginal", "id", "playstyle", "meter", "isNoCmod"])
    d = json.load(open(f)); return pd.DataFrame(d["data"] if isinstance(d, dict) else d)

def entrant_files(year): return glob.glob(str(ITL / str(year) / "entrants" / "*.json"))

def load(year, excluded=()):
    rows = []
    for f in entrant_files(year):
        d = json.load(open(f)); d = d.get("data", d); e = d["entrant"]
        for s in d["topScores"]:
            rows.append({"player": e["id"], "item": s["chartHash"], "ex": s["ex"] / 10000.0, "clearType": s["clearType"], "passes": s["totalPasses"],
                         "added": s["dateAdded"], "improved": s["lastImproved"]})
    df = pd.DataFrame(rows)
    charts = chart_list(year)
    # charts missing from the list (unlocks the fetching account could not open) come from the season's simfiles
    loc = pd.read_csv(features_csv(year), usecols=["hash", "meter", "title"]).drop_duplicates("hash")
    loc = loc[~loc.hash.isin(charts.hash)]
    charts = pd.concat([charts, pd.DataFrame({"hash": loc.hash, "playstyle": 1, "meter": loc.meter, "title": loc.title})], ignore_index=True)
    df = df.merge(charts[["hash", "playstyle", "meter"]], left_on="item", right_on="hash", how="left")
    df = df[(df.playstyle == 1) & ~df.item.isin(set(excluded))].copy()
    for c in ("added", "improved"): df[c] = pd.to_datetime(df[c], utc=True)
    t = (df.improved - df.improved.min()).dt.total_seconds() / (365.25 * 86400)
    df["t"] = t - t.mean()
    df["x"] = np.log2(df.passes.clip(lower=1)); df["y"] = transform(df.ex)
    return df, charts

def fit(df, drift=False, attempts=False, iters=400, tol=1e-8):
    p_idx, players = pd.factorize(df.player); i_idx, items = pd.factorize(df.item)
    y, t, x = df.y.to_numpy(float), df.t.to_numpy(float), df.x.to_numpy(float)
    nP, nI = len(players), len(items)
    cnt_p = np.bincount(p_idx, minlength=nP).astype(float); cnt_i = np.bincount(i_idx, minlength=nI).astype(float)
    tbar = np.bincount(p_idx, t, minlength=nP) / cnt_p; tc = t - tbar[p_idx]; stt = np.bincount(p_idx, tc * tc, minlength=nP)
    theta = np.zeros(nP); delta = np.zeros(nP); beta = np.zeros(nI); gamma = 0.0; s2 = np.var(y)
    for it in range(iters):
        r = y - theta[p_idx] - delta[p_idx] * t - gamma * x
        beta_new = np.bincount(i_idx, r, minlength=nI) / cnt_i
        r = y - beta_new[i_idx] - gamma * x
        rbar = np.bincount(p_idx, r, minlength=nP) / cnt_p
        if drift:
            lam = s2 / PRIOR_SD_DELTA ** 2
            delta_new = np.bincount(p_idx, (r - rbar[p_idx]) * tc, minlength=nP) / (stt + lam)
        else:
            delta_new = delta
        theta_new = rbar - delta_new * tbar
        shift = theta_new.mean(); theta_new -= shift; beta_new += shift
        if attempts:
            r = y - theta_new[p_idx] - delta_new[p_idx] * t - beta_new[i_idx]
            gamma_new = float((r * x).sum() / (x * x).sum()) if (x * x).sum() > 0 else 0.0
        else:
            gamma_new = 0.0
        res = y - theta_new[p_idx] - delta_new[p_idx] * t - beta_new[i_idx] - gamma_new * x; s2 = float((res ** 2).mean())
        done = max(np.abs(theta_new - theta).max(), np.abs(beta_new - beta).max(), np.abs(delta_new - delta).max(), abs(gamma_new - gamma)) < tol
        theta, delta, beta, gamma = theta_new, delta_new, beta_new, gamma_new
        if done: break
    return {"theta": pd.Series(theta, index=players), "delta": pd.Series(delta, index=players), "beta": pd.Series(beta, index=items),
            "gamma": gamma, "s2": s2, "iters": it + 1, "resid": res}
