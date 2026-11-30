"""pPSD, the chart-content rating of every SEASON chart in ITL blocks, used as the difficulty prior for charts with few scores.
1. Population difficulty per season: population_joint.fit_joint on each season's scores (charts with >= 30 scores kept).
2. Scale: PSD = (d - a) / b with d = -beta, a and b the REF season's fit of d on the ITL meter. Other seasons are shifted onto
   it by chart content: shift = mean(predicted d) - mean(measured d), the predictor trained on REF only.
3. H4 trained on the TRAIN seasons plus the SEASON charts of the other song-grouped folds (5 folds), rating each SEASON chart.
Writes data/work/psd_<SEASON>.csv (hash, title, block_est, pd_measured)."""
import numpy as np, pandas as pd, statsmodels.api as sm, lightgbm as lgb
from scipy.stats import spearmanr
from sklearn.linear_model import RidgeCV
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.model_selection import GroupKFold
from config import SEASON, TRAIN, REF, EXCLUDED, PSD, features_csv
from population import load
from population_joint import fit_joint
from h4 import H4, TERMS, LGB, content_columns

excluded = set(pd.read_csv(EXCLUDED).hash)
def features(y): f = pd.read_csv(features_csv(y)).drop_duplicates("hash"); return f[~f.hash.isin(excluded)].reset_index(drop=True)

def season(y):
    df, charts = load(y, excluded)
    m = fit_joint(df)
    t = df.groupby("item").agg(n=("y", "size"), mean_log2_passes=("x", "mean"))
    t["pop"] = -m["beta"].reindex(t.index)
    t = t.join(charts.drop_duplicates("hash").set_index("hash")[["meter"]].rename(columns={"meter": "itl_meter"}))
    d = features(y).merge(t, left_on="hash", right_index=True); d = d[d.n >= 30].copy(); d["season"] = y
    print(f"{y}: {len(df)} scores, {len(d)} charts with >= 30; gamma {m['gamma']:.4f}", flush=True)
    return d, m["gamma"]

def clip(p, y): lo, hi = np.min(y), np.max(y); pad = 0.1 * (hi - lo); return np.clip(p, lo - pad, hi + pad)
def log1p_frame(X):
    X = X.copy()
    for c in X.columns:
        if (X[c] >= 0).all(): X[c] = np.log1p(X[c])
    return X
def blend(tr, y, te, cols):
    """0.7 GBM + 0.3 ridge on all content features, each clipped to 10 % beyond the training range"""
    g = lgb.LGBMRegressor(**LGB).fit(tr[cols], y).predict(te[cols])
    r = make_pipeline(StandardScaler(), RidgeCV(alphas=np.logspace(-2, 3, 20))).fit(log1p_frame(tr[cols]).fillna(0), y).predict(log1p_frame(te[cols]).fillna(0))
    return 0.7 * clip(g, y) + 0.3 * clip(r, y)

D, gamma = {}, {}
for y in (*TRAIN, SEASON): D[y], gamma[y] = season(y)
ref = D[REF]
cal = sm.OLS(ref["pop"], sm.add_constant(ref.itl_meter)).fit(); A, B = float(cal.params["const"]), float(cal.params["itl_meter"])
cols = content_columns(ref.columns)
for y, d in D.items():
    shift = 0.0 if y == REF else float(np.mean(blend(ref, ref["pop"].to_numpy(float), d, cols)) - np.mean(d["pop"]))
    d["pop_anchored"] = d["pop"] + shift; d["pd_measured"] = (d.pop_anchored - A) / B
    print(f"{y}: shift {shift / B:+.3f} blocks", flush=True)
print(f"scale (ITL {REF}, {len(ref)} charts): PSD = (d - ({A:.4f})) / {B:.4f}")

pool = pd.concat(D.values(), ignore_index=True).drop_duplicates("hash").reset_index(drop=True)
cols = content_columns(pool.columns)
target = features(SEASON).copy()
old = pool[pool.season < SEASON]; cur = pool[pool.season == SEASON]
song = target.title.str.lower().str.replace(r"^\[\d+\]\s*", "", regex=True).str.strip()
cross = np.zeros(len(target))
for a, b in GroupKFold(5).split(target, groups=pd.factorize(song)[0]):
    tr = pd.concat([old, cur[~cur.hash.isin(target.hash.iloc[b])]])
    cross[b] = H4(TERMS, cols).fit(tr, tr.pop_anchored.to_numpy(float)).predict(target.iloc[b])
target["block_est"] = (cross - A) / B
out = target[["hash", "title", "block_est"]].merge(cur[["hash", "pd_measured"]], on="hash", how="left")
e = (out.block_est - out.pd_measured).dropna()
print(f"{SEASON} charts with >= 30 scores: n {len(e)} MAE {e.abs().mean():.3f} bias {e.mean():+.3f} rho {spearmanr(out.dropna().block_est, out.dropna().pd_measured).correlation:.3f}")
out.sort_values("block_est", ascending=False).to_csv(PSD, index=False)
print("wrote", PSD, len(out))
