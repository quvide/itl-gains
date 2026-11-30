"""H4, the chart-content rating: a non-negative log-linear formula on eight frozen, directed terms plus a gradient-boosted tree on
its residual over all content features, the tree's correction clipped to the training residual range."""
import numpy as np, pandas as pd, lightgbm as lgb
from scipy.optimize import nnls

SEED = 20261025
TERMS = ["density_top10_mean", "move_jack_rate_peak", "move_facing_nonfront_frac", "rhythm_ioi_entropy", "density_p50",
         "strain_move_mean", "stream_x_bpm", "move_colrep_speed_mean"]
DOWN = ["rhythm_ioi_median", "rhythm_ioi_p5", "rhythm_ioi_min", "move_foot_ioi_median", "move_foot_ioi_p5"]
LGB = dict(objective="regression", learning_rate=0.03, n_estimators=600, num_leaves=15, min_child_samples=10, subsample=0.8, subsample_freq=1,
           colsample_bytree=0.7, reg_lambda=1.0, random_state=SEED, deterministic=True, force_row_wise=True, num_threads=1, verbose=-1)

def content_columns(cols):
    """features.py columns describing the chart itself (no metadata, no baselines)"""
    return ([c for c in cols if c.startswith(("density_", "tempo_", "stream_")) or c in
             ("n_notes", "n_mines", "duration", "n_holds", "n_rolls", "hold_seconds", "n_rows", "n_jumps", "jump_frac", "hold_frac", "mine_per_min")]
            + [c for c in cols if c.startswith("rhythm_")]
            + [c for c in cols if c.startswith(("tech_", "err_", "cost_", "move_")) or c == "hold_steps_inside_pm"]
            + [c for c in cols if c.startswith("strain_")])

def signed_log(df, cols):
    X = np.log1p(df[cols].to_numpy(float))
    for i, c in enumerate(cols):
        if c in DOWN: X[:, i] = -X[:, i]
    return X

class Formula:
    """d = c + sum_k w_k s_k(x_k), w_k >= 0, s_k the signed log1p standardised on the training set"""
    def __init__(self, cols): self.cols = list(cols)
    def design(self, df, fit=False):
        Z = signed_log(df, self.cols)
        if fit: self.mu, self.sd = Z.mean(0), Z.std(0) + 1e-9
        Z = (Z - self.mu) / self.sd
        n = len(Z); return np.column_stack([Z, np.ones(n), -np.ones(n)])
    def fit(self, df, y):
        X = self.design(df, fit=True); self.w, _ = nnls(X, y); return self
    def predict(self, df): return self.design(df) @ self.w

class H4:
    def __init__(self, terms, content): self.terms, self.content = list(terms), list(content)
    def fit(self, df, y):
        self.formula = Formula(self.terms).fit(df, y); r = y - self.formula.predict(df)
        self.lo, self.hi = r.min(), r.max()
        self.tree = lgb.LGBMRegressor(**LGB).fit(df[self.content], r); return self
    def predict(self, df): return self.formula.predict(df) + np.clip(self.tree.predict(df[self.content]), self.lo, self.hi)
