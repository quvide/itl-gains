"""Floor + spread population model with a low-rank player x chart term inside the likelihood:
y_ij = theta_i + delta_i t + beta_j + gamma x + u_i . v_j, observed above the floor.
Fitted by alternation: the base model with o = u.v as a fixed offset, then u, v by weighted
ALS on the floor-corrected working residuals; charts in `exclude` get no factors (offset 0) but keep a difficulty.
  fit_joint(df, exclude, k, lam, rounds)  base fit dict (as fit_floor with spread) plus "U" (players x k) and "V" (charts x k)"""
import numpy as np, pandas as pd
from scipy.optimize import minimize
from population_floor import fit_floor, mills, spread_at, norm, KNOTS, CLIP, FLOOR_Y, PRIOR_SD_DELTA

def fit_floor_off(df, o, init, c=FLOOR_Y, outer=300, tol=1e-6):
    p, players = pd.factorize(df.player); i, items = pd.factorize(df.item)
    y = np.maximum(df.y.to_numpy(float), c + CLIP); t = df.t.to_numpy(float); x = df.x.to_numpy(float)
    nP, nI = len(players), len(items)
    th = init["theta"].reindex(players).fillna(0).to_numpy().copy(); de = init["delta"].reindex(players).fillna(0).to_numpy().copy()
    be = init["beta"].reindex(items).fillna(init["beta"].mean()).to_numpy().copy(); ga = init["gamma"]; ls = np.array(init["ls"]); tau2 = init["tau2"]
    def nll(ls_, mu):
        sk = spread_at(mu, ls_); return -(norm.logpdf((y - mu) / sk) - np.log(sk) - norm.logsf((c - mu) / sk)).mean()
    for it in range(outer):
        mu = th[p] + de[p] * t + be[i] + ga * x + o; sk = spread_at(mu, ls); w = 1 / (sk * sk)
        z = y - sk * mills((c - mu) / sk) - o
        wp = np.bincount(p, w, minlength=nP); wi = np.bincount(i, w, minlength=nI)
        tbar = np.bincount(p, w * t, minlength=nP) / wp; tc = t - tbar[p]; stt = np.bincount(p, w * tc * tc, minlength=nP)
        old = (th.copy(), be.copy())
        for _ in range(3):
            r = z - th[p] - de[p] * t - ga * x; be = np.bincount(i, w * r, minlength=nI) / wi
            r = z - be[i] - ga * x; swr = np.bincount(p, w * r, minlength=nP)
            de = np.bincount(p, w * (r - (swr / wp)[p]) * tc, minlength=nP) / (stt + 1 / PRIOR_SD_DELTA ** 2)
            th = swr / (wp + 1 / tau2) - de * tbar
            r = z - th[p] - de[p] * t - be[i]; ga = float((w * r * x).sum() / (w * x * x).sum())
        mu = th[p] + de[p] * t + be[i] + ga * x + o
        if it % 10 == 9: ls = minimize(nll, ls, args=(mu,), method="L-BFGS-B", bounds=[(-2.5, 0.7)] * len(ls)).x
        if max(np.abs(th - old[0]).max(), np.abs(be - old[1]).max()) < tol and it >= 30: break
    sk = spread_at(mu, ls); s = float(np.sqrt((sk ** 2).mean()))
    return {"theta": pd.Series(th, index=players), "delta": pd.Series(de, index=players), "beta": pd.Series(be, index=items), "gamma": ga,
            "s": s, "s2": s * s, "c": c, "kappa": s * s / tau2, "tau2": tau2, "knots": KNOTS.tolist(), "ls": [float(v) for v in ls], "iters": it + 1,
            "loglik": float((norm.logpdf((y - mu) / sk) - np.log(sk) - norm.logsf((c - mu) / sk)).mean())}

def als(player, item, r, w, k, lam, iters=40, seed=0):
    p, P = pd.factorize(player); i, I = pd.factorize(item); rng = np.random.default_rng(seed)
    U = rng.normal(0, .1, (len(P), k)); V = rng.normal(0, .1, (len(I), k))
    rows = pd.Series(np.arange(len(p))).groupby(p).indices; cols = pd.Series(np.arange(len(i))).groupby(i).indices
    def side(A, B, groups, other):
        for a, sel in groups.items():
            X = B[other[sel]]; Xw = X * w[sel, None]
            A[a] = np.linalg.solve(Xw.T @ X + lam * np.eye(k), Xw.T @ r[sel])
    for _ in range(iters):
        side(V, U, cols, p); side(U, V, rows, i)
    return pd.DataFrame(U, index=P), pd.DataFrame(V, index=I)

def fit_joint(df, exclude=(), k=5, lam=3.0, rounds=10, c=FLOOR_Y):
    df = df.reset_index(drop=True)
    m = fit_floor(df, c, theta_prior=True, spread=True)
    keep = ~df.item.isin(set(exclude)).to_numpy(); fr = df[keep]
    o = np.zeros(len(df))
    for rd in range(rounds):
        mu0 = (m["theta"].reindex(fr.player).to_numpy() + m["delta"].reindex(fr.player).to_numpy() * fr.t.to_numpy()
               + m["beta"].reindex(fr.item).to_numpy() + m["gamma"] * fr.x.to_numpy())
        mu = mu0 + o[keep]; sk = spread_at(mu, np.array(m["ls"]))
        r = np.maximum(fr.y.to_numpy(float), c) - mu0 - sk * mills((c - mu) / sk); w = 1 / sk ** 2
        U, V = als(fr.player, fr.item, r, w / w.mean(), k, lam, seed=rd)
        o = np.zeros(len(df)); o[keep] = (U.reindex(fr.player).to_numpy() * V.reindex(fr.item).to_numpy()).sum(1)
        m = fit_floor_off(df, o, m, c)
    return dict(m, U=U, V=V, k=k, lam=lam, rounds=rounds)
