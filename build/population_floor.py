"""drift_att with a pass floor: ITL records passes only, so a score is observed only above a floor c (in y = -ln(1 - EX)).
Fitted by truncated-normal likelihood; its score equations are least squares on z = y - s * lambda((c - mu) / s), iterated.
Player skill gets a normal prior (sd = robust sd of the plain fit's theta, mean 0): without it the skill of a player whose
scores all sit at the floor runs to minus infinity. Floor 1.1 (66.7 % EX) was chosen by validation inside the training scores; 63-70 % is equivalent.
spread=True lets the score noise depend on the predicted level: log s piecewise linear in the latent mean over KNOTS, fitted by
likelihood, everything else by least squares weighted 1 / s^2.
  fit_floor(df)                population fit, same return shape as population.fit plus s, c, kappa (and knots, ls with spread)
  player_fit(...)              theta, delta of every player with chart difficulty fixed (what public/model.js does in the browser)
  tmean / tmedian / tquantile  observed-score predictions from the latent mean"""
import numpy as np, pandas as pd
from scipy.stats import norm
from scipy.optimize import minimize
from population import fit, PRIOR_SD_DELTA

FLOOR_Y = 1.1
CLIP = 1e-3
KNOTS = np.array([0.8, 1.5, 2.2, 3.0, 3.8, 4.6, 5.4, 6.2])

def mills(a): return np.exp(norm.logpdf(a) - norm.logsf(a))
def tmean(mu, c, s): return mu + s * mills((c - mu) / s)
def tquantile(mu, c, s, q): return mu - s * norm.ppf((1 - q) * norm.sf((c - mu) / s))
def tmedian(mu, c, s): return tquantile(mu, c, s, 0.5)

def spread_at(mu, ls): return np.exp(np.interp(mu, KNOTS, ls))

def robust_var(v): q = np.quantile(v, [.25, .75]); return float(((q[1] - q[0]) / 1.349) ** 2)

def player_fit(p, nP, y, t, x, beta_i, gamma, s, c, kappa, ls=None, iters=2000, tol=1e-9):
    """theta, delta per player given beta: weighted ridge of z - beta - gamma x on (1, t), prior precision kappa / s^2 on the level
    and 1 / PRIOR_SD_DELTA^2 on the slope. s is the (rms) noise; with ls the noise of each score follows spread_at."""
    y = np.maximum(y, c + CLIP); th = np.zeros(nP); de = np.zeros(nP)
    for it in range(iters):
        mu = th[p] + de[p] * t + beta_i + gamma * x; sk = spread_at(mu, ls) if ls is not None else np.full(len(y), s); w = 1 / (sk * sk)
        r = y - sk * mills((c - mu) / sk) - beta_i - gamma * x
        wp = np.bincount(p, w, minlength=nP); swr = np.bincount(p, w * r, minlength=nP); tbar = np.bincount(p, w * t, minlength=nP) / wp; tc = t - tbar[p]
        de_n = np.bincount(p, w * (r - (swr / wp)[p]) * tc, minlength=nP) / (np.bincount(p, w * tc * tc, minlength=nP) + 1 / PRIOR_SD_DELTA ** 2)
        th_n = swr / (wp + kappa / (s * s)) - de_n * tbar
        d = max(np.abs(th_n - th).max(), np.abs(de_n - de).max()); th, de = th_n, de_n
        if d < tol: break
    return th, de, it + 1

def fit_floor(df, c=FLOOR_Y, theta_prior=True, spread=False, outer=300, tol=1e-6):
    p, players = pd.factorize(df.player); i, items = pd.factorize(df.item)
    y = np.maximum(df.y.to_numpy(float), c + CLIP); t = df.t.to_numpy(float); x = df.x.to_numpy(float)
    nP, nI = len(players), len(items)
    m0 = fit(df, True, True)
    th = m0["theta"].reindex(players).to_numpy().copy(); de = m0["delta"].reindex(players).to_numpy().copy(); be = m0["beta"].reindex(items).to_numpy().copy()
    ga = m0["gamma"]; s = float(np.sqrt(m0["s2"])); tau2 = robust_var(th); ls = np.full(len(KNOTS), np.log(s))
    def nll(ls_, mu):
        sk = spread_at(mu, ls_); return -(norm.logpdf((y - mu) / sk) - np.log(sk) - norm.logsf((c - mu) / sk)).mean()
    for it in range(outer):
        mu = th[p] + de[p] * t + be[i] + ga * x; sk = spread_at(mu, ls) if spread else np.full(len(y), s); w = 1 / (sk * sk)
        z = y - sk * mills((c - mu) / sk)
        wp = np.bincount(p, w, minlength=nP); wi = np.bincount(i, w, minlength=nI)
        tbar = np.bincount(p, w * t, minlength=nP) / wp; tc = t - tbar[p]; stt = np.bincount(p, w * tc * tc, minlength=nP)
        old = (th.copy(), be.copy())
        for _ in range(3):
            r = z - th[p] - de[p] * t - ga * x; be = np.bincount(i, w * r, minlength=nI) / wi
            r = z - be[i] - ga * x; swr = np.bincount(p, w * r, minlength=nP)
            de = np.bincount(p, w * (r - (swr / wp)[p]) * tc, minlength=nP) / (stt + 1 / PRIOR_SD_DELTA ** 2)
            th = swr / (wp + (1 / tau2 if theta_prior else 0.0)) - de * tbar
            if not theta_prior: sh = th.mean(); th -= sh; be += sh
            r = z - th[p] - de[p] * t - be[i]; ga = float((w * r * x).sum() / (w * x * x).sum())
        mu = th[p] + de[p] * t + be[i] + ga * x
        if spread:
            if it % 10 == 9: ls = minimize(nll, ls, args=(mu,), method="L-BFGS-B", bounds=[(-2.5, 0.7)] * len(ls)).x
            s = float(np.sqrt((spread_at(mu, ls) ** 2).mean()))
        else:
            a = (c - mu) / s; l = mills(a); s = float(np.sqrt(((y - mu) ** 2).sum() / max((1 + a * l).sum(), 1.0)))
        if max(np.abs(th - old[0]).max(), np.abs(be - old[1]).max()) < tol and not (spread and it < 30): break
    sk = spread_at(mu, ls) if spread else np.full(len(y), s)
    out = {"theta": pd.Series(th, index=players), "delta": pd.Series(de, index=players), "beta": pd.Series(be, index=items), "gamma": ga,
           "s": s, "s2": s * s, "c": c, "kappa": s * s / tau2 if theta_prior else 0.0, "tau2": tau2, "iters": it + 1,
           "loglik": float((norm.logpdf((y - mu) / sk) - np.log(sk) - norm.logsf((c - mu) / sk)).mean())}
    if spread: out.update(knots=KNOTS.tolist(), ls=[float(v) for v in ls])
    return out
