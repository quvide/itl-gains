// Per-entrant expected ranking-point gains. Port of the population model's
// per-player step (build/population_floor.py player_fit): chart difficulty (beta), replay slope (gamma), score noise (s2)
// and the pass floor stay fixed from the snapshot fit; the entrant's skill (theta) and drift (delta) are re-estimated
// from whatever scores are given. Scores exist only above the floor, so every prediction is of a passed play.

const YEAR_S = 365.25 * 86400;
const N_DRAWS = 2001;
const S2_ME_PRIOR_N = 5; // shrink the entrant's residual variance toward the population's (few-score entrants)
const FLOOR_CLIP = 1e-3;

export const transform = ex => -Math.log1p(-Math.min(Math.max(ex, 0), 0.9995));
export const inverse = y => 1 - Math.exp(-y);
const fcurve = ex => (40 ** ((Math.min(Math.max(ex, 0), 1) * 100) / 40) - 1) / (40 ** 2.5 - 1);
export const exPoints = ex => Math.floor((1000 * (100 ** (Math.max(0, ex * 100 - 85) / 15) - 1)) / 99);
export const songPoints = (c, ex) => c.Pp + c.Ps * fcurve(ex);

function normQuantile(p) {
  // Acklam's rational approximation
  const a = [
    -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239,
  ];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [
    -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968,
    2.938163982698783,
  ];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p > 1 - pl) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return (
      -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  const q = p - 0.5,
    r = q * q;
  return (
    ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
  );
}
function erfc(x) {
  // Numerical Recipes erfccheb-style rational fit, relative error < 1.2e-7
  const z = Math.abs(x),
    t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}
const normSf = a => 0.5 * erfc(a / Math.SQRT2);
// phi(a) / sf(a): how far the mean of a standard normal cut off below a sits above zero
const mills = a => (a === -Infinity ? 0 : a > 25 ? a + 1 / a : Math.exp(-0.5 * a * a) / 2.5066282746310002 / normSf(a));
const interp = (x, xs, ys) => {
  if (x <= xs[0]) return ys[0];
  for (let k = 1; k < xs.length; k++)
    if (x <= xs[k]) return ys[k - 1] + ((ys[k] - ys[k - 1]) * (x - xs[k - 1])) / (xs[k] - xs[k - 1]);
  return ys[ys.length - 1];
};
const U = Float64Array.from({ length: N_DRAWS }, (_, k) => 1 - (k + 0.5) / N_DRAWS);
const at = q => Math.round(q * (N_DRAWS - 1));

function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const p = (sorted.length - 1) * q,
    lo = Math.floor(p),
    hi = Math.ceil(p);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo);
}
const median = a =>
  quantile(
    [...a].sort((x, y) => x - y),
    0.5,
  );
const sumTop = (vals, n) => {
  const s = [...vals].sort((a, b) => b - a);
  let t = 0;
  for (let i = 0; i < Math.min(n, s.length); i++) t += s[i];
  return t;
};

function solve(A, y) {
  const n = y.length,
    M = A.map((row, i) => [...row, y[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    [M[i], M[p]] = [M[p], M[i]];
    for (let k = i + 1; k < n; k++) {
      const f = M[k][i] / M[i][i];
      for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
  }
  return x;
}

// ridge of r on Z with an unpenalised intercept; lambda by leave-one-out (hat matrix); returns the slopes (zeros if no lambda beats the mean)
function ridgeLoo(Z, r, lambdas) {
  const n = r.length,
    d = Z[0].length,
    X = Z.map(z => [1, ...z]);
  const XtX = Array.from({ length: d + 1 }, () => new Array(d + 1).fill(0)),
    Xtr = new Array(d + 1).fill(0);
  for (let i = 0; i < n; i++)
    for (let a = 0; a <= d; a++) {
      Xtr[a] += X[i][a] * r[i];
      for (let b = 0; b <= d; b++) XtX[a][b] += X[i][a] * X[i][b];
    }
  const rs = r.reduce((a, v) => a + v, 0);
  let bestErr = r.reduce((a, v) => a + (v - (rs - v) / (n - 1)) ** 2, 0) / n,
    bestLam = Infinity;
  const penal = lam => XtX.map((row, a) => row.map((v, b) => v + (a === b && a > 0 ? lam : 0)));
  for (const lam of lambdas) {
    const A = penal(lam),
      Ai = A.map((_, j) => solve(A, A.map((__, i) => (i === j ? 1 : 0)))),
      b = solve(A, Xtr);
    let err = 0;
    for (let i = 0; i < n; i++) {
      const x = X[i];
      let h = 0,
        p = 0;
      for (let a = 0; a <= d; a++) {
        p += x[a] * b[a];
        for (let c = 0; c <= d; c++) h += x[a] * Ai[c][a] * x[c];
      }
      err += ((r[i] - p) / Math.max(1 - h, 1e-9)) ** 2;
    }
    if (err / n < bestErr) {
      bestErr = err / n;
      bestLam = lam;
    }
  }
  return Number.isFinite(bestLam) ? solve(penal(bestLam), Xtr).slice(1) : new Array(d).fill(0);
}

// scores: [{i: chart index, ex: 0..1, pts, passes, date: Date}]
export function analyse(model, scores, { leaderboard, selfId, self, fitOnly = false } = {}) {
  const C = model.charts,
    { gamma, s2, rho, topn: TOPN } = model;
  const SLOTS = Object.fromEntries(Object.entries(model.slots).map(([k, v]) => [+k, v]));
  const t0 = Date.parse(model.t0);
  const tOf = date => (date.getTime() - t0) / 1000 / YEAR_S - model.tmean;
  const floor = model.floor ?? -Infinity,
    kappa = model.kappa ?? 0,
    sPop = Math.sqrt(s2);
  // score noise at a predicted level: model.spread = {knots, ls} (log sd, piecewise linear in the latent mean), else one value
  const SP = model.spread,
    sAt = SP ? mu => Math.exp(interp(mu, SP.knots, SP.ls)) : () => sPop;
  const me = scores
    .filter(s => C[s.i])
    .map(s => ({
      ...s,
      t: tOf(s.date),
      x: Math.log2(Math.max(1, s.passes)),
      y: Math.max(transform(s.ex), floor + FLOOR_CLIP),
    }));
  const byChart = new Map(me.map(s => [s.i, s]));
  const tNow = Math.max(tOf(new Date(model.snapshot)), ...me.map(s => s.t));

  // skill and drift with chart difficulty fixed: weighted least squares on y minus the floor's expected lift, iterated;
  // with model.profile, alternated with the entrant's loadings on the chart factors c.z (fitOnly returns the first, factor-free round)
  const K = model.profile ?? 0,
    trn = me.filter(s => !C[s.i].excluded),
    rounds = K && trn.length >= 3 ? 6 : 1;
  let theta = 0,
    delta = 0,
    pw = new Array(K).fill(0);
  const prof = c => (K ? c.z.reduce((a, v, k) => a + v * pw[k], 0) : 0);
  for (let round = 0; round < rounds; round++) {
    if (me.length) {
      const n = me.length,
        off = me.map(s => C[s.i].beta + gamma * s.x + prof(C[s.i])),
        r = new Float64Array(n),
        w = new Float64Array(n);
      for (let it = 0; it < 2000; it++) {
        let sw = 0,
          swr = 0,
          swt = 0;
        for (let k = 0; k < n; k++) {
          const mu = theta + delta * me[k].t + off[k],
            sk = sAt(mu);
          r[k] = me[k].y - sk * mills((floor - mu) / sk) - off[k];
          w[k] = 1 / (sk * sk);
          sw += w[k];
          swr += w[k] * r[k];
          swt += w[k] * me[k].t;
        }
        const rbar = swr / sw,
          tbar = swt / sw;
        let num = 0,
          stt = 0;
        for (let k = 0; k < n; k++) {
          num += w[k] * (r[k] - rbar) * (me[k].t - tbar);
          stt += w[k] * (me[k].t - tbar) ** 2;
        }
        const d = num / (stt + 1 / model.prior_sd_delta ** 2),
          th = swr / (sw + kappa / s2) - d * tbar;
        const step = Math.max(Math.abs(th - theta), Math.abs(d - delta));
        theta = th;
        delta = d;
        if (step < 1e-9) break;
      }
    }
    if (fitOnly) return { theta, delta };
    if (rounds > 1) {
      const r = trn.map(s => {
        const mu0 = theta + delta * s.t + C[s.i].beta + gamma * s.x,
          mu = mu0 + prof(C[s.i]),
          sk = sAt(mu);
        return s.y - sk * mills((floor - mu) / sk) - mu0;
      });
      pw = ridgeLoo(
        trn.map(s => C[s.i].z),
        r,
        [3, 10, 30, 100, 300, 1000],
      );
    }
  }
  let fsum = 0;
  for (const s of me) {
    const mu = theta + delta * s.t + C[s.i].beta + prof(C[s.i]) + gamma * s.x,
      sk = sAt(mu),
      a = (floor - mu) / sk,
      l = mills(a);
    s.resid = s.y - mu - sk * l;
    s.sk = sk;
    fsum += a === -Infinity ? 1 : 1 + a * l - l * l; // variance of an observed score relative to its noise
  }

  // the entrant's noise relative to the population's
  const noise = (me.reduce((a, s) => a + (s.resid / s.sk) ** 2, 0) + S2_ME_PRIOR_N) / (fsum + S2_ME_PRIOR_N);

  const ptsSorted = me.map(s => s.pts).sort((a, b) => b - a);
  const cutoff = ptsSorted.length >= TOPN ? ptsSorted[TOPN - 1] : 0;
  const songPts = ptsSorted.slice(0, TOPN).reduce((a, b) => a + b, 0);
  const epBy = {};
  for (const s of me) (epBy[C[s.i].meter] ??= new Map()).set(s.i, exPoints(s.ex));
  const epTotal = Object.entries(SLOTS).reduce((a, [m, n]) => a + sumTop(epBy[m]?.values() ?? [], n), 0);
  function epGain(i, mtr, vals) {
    const n = SLOTS[mtr] ?? 0,
      out = new Float64Array(vals.length);
    if (!n) return out;
    const d = epBy[mtr] ?? new Map(),
      old = d.get(i) ?? 0;
    const others = [...d]
      .filter(([k]) => k !== i)
      .map(([, v]) => v)
      .sort((a, b) => b - a);
    if (others.length >= n) {
      const rest = others.slice(0, n - 1).reduce((a, b) => a + b, 0),
        floor = others[n - 1],
        now = rest + Math.max(old, floor);
      for (let k = 0; k < vals.length; k++) out[k] = rest + Math.max(Math.max(old, vals[k]), floor) - now;
    } else {
      for (let k = 0; k < vals.length; k++) out[k] = Math.max(old, vals[k]) - old;
    }
    return out;
  }

  const tCons = me.length ? median(me.map(s => s.t)) : tNow;
  const rows = C.map((c, i) => {
    const s = byChart.get(i),
      played = !!s,
      passes = played ? s.passes : 0;
    const base = theta + delta * tNow + c.beta + prof(c) + gamma * Math.log2(passes + 1);
    const baseC = theta + delta * tCons + c.beta + prof(c) + gamma * Math.log2(passes + 1);
    const mu = played ? base + rho * s.resid : base;
    const muC = mu + baseC - base,
      sdF = played ? Math.sqrt((1 - rho) * noise) : Math.sqrt(noise + 1 / Math.max(c.n, 1));
    const sd = sdF * sAt(mu),
      sdC = sdF * sAt(muC);
    const exs = new Float64Array(N_DRAWS),
      exc = new Float64Array(N_DRAWS),
      nw = new Float64Array(N_DRAWS),
      nwc = new Float64Array(N_DRAWS);
    const ep = new Float64Array(N_DRAWS),
      epc = new Float64Array(N_DRAWS);
    const sf = normSf((floor - mu) / sd),
      sfC = normSf((floor - muC) / sdC);
    for (let k = 0; k < N_DRAWS; k++) {
      // quantiles of the normal above the floor
      exs[k] = inverse(Math.max(floor, mu - sd * normQuantile(U[k] * sf)));
      exc[k] = inverse(Math.max(floor, muC - sdC * normQuantile(U[k] * sfC)));
      nw[k] = songPoints(c, exs[k]);
      nwc[k] = songPoints(c, exc[k]);
      ep[k] = exPoints(exs[k]);
      epc[k] = exPoints(exc[k]);
    }
    const old = played ? s.pts : 0,
      inTop = played && old >= cutoff,
      ref = inTop ? old : Math.max(old, cutoff);
    const eg = epGain(i, c.meter, ep),
      egc = epGain(i, c.meter, epc);
    let gsp = 0,
      gep = 0,
      gc = 0,
      pg = 0,
      xg = 0,
      xgc = 0;
    const exOld = played ? s.ex : 0;
    for (let k = 0; k < N_DRAWS; k++) {
      gsp += Math.max(0, nw[k] - ref);
      gep += eg[k];
      gc += Math.max(0, nwc[k] - ref) + egc[k];
      if (nw[k] > ref || eg[k] > 0) pg++;
      xg += Math.max(0, exs[k] - exOld);
      xgc += Math.max(0, exc[k] - exOld);
    }
    return {
      i,
      title: c.title,
      subtitle: c.subtitle,
      diff: c.diff,
      chartId: c.chartId,
      meter: c.meter,
      clear: played ? (s.clear ?? 1) : 0,
      grade: played ? (s.grade ?? 0) : 0,
      date: played ? s.date : null,
      unlock: c.unlock,
      nocmod: c.nocmod,
      gimmick: c.gimmick,
      points: Math.round(c.Pp + c.Ps),
      psd: c.psd,
      n: c.n,
      tech: c.tech,
      tech_tip: c.tech_tip,
      tech2: c.tech2,
      tpm: c.tpm,
      stream: c.stream,
      bd: c.bd,
      se: c.se,
      sb: c.sb,
      rhy: c.rhy,
      bpm: c.bpm,
      bpmr: c.bpmr,
      played,
      passes,
      ex_now: played ? s.ex * 100 : null,
      pts_now: played ? s.pts : null,
      ex_pred: exs[at(0.5)] * 100,
      ex_pred_cons: exc[at(0.5)] * 100,
      pts_pred: nw[at(0.5)],
      pts_pred_cons: nwc[at(0.5)],
      p_gain: pg / N_DRAWS,
      gain_sp: Math.round(gsp / N_DRAWS),
      gain_ep: Math.round(gep / N_DRAWS),
      gain_rank: Math.round((gsp + gep) / N_DRAWS),
      gain_rank_cons: Math.round(gc / N_DRAWS),
      ex_gain: played ? (xg / N_DRAWS) * 100 : null,
      ex_gain_cons: played ? (xgc / N_DRAWS) * 100 : null,
    };
  });
  // greedy plan on median outcomes, best 75 recomputed after each step
  const topDelta = (sorted, n, old, v) => {
    // change of the top-n sum of a desc-sorted multiset when old (0 = absent) is raised to v
    if (v <= old) return 0;
    const kth = sorted.length >= n ? sorted[n - 1] : 0,
      full = sorted.length >= n;
    if (old > 0 && (!full || old >= kth)) return v - old;
    if (!full) return v;
    return v > kth ? v - kth : 0;
  };
  const book = { sp: new Map(me.map(s => [s.i, s.pts])), ex: new Map(me.map(s => [s.i, s.ex])) };
  const COLS = { main: ["pts_pred", "ex_pred"], cons: ["pts_pred_cons", "ex_pred_cons"] };
  // greedy sequence over the given rows until no chart adds points
  function plan(cand, mode = "main") {
    const [col, xcol] = COLS[mode];
    const sp = new Map(book.sp),
      ex = new Map(book.ex),
      steps = [];
    let cum = 0,
      cumSp = 0;
    for (;;) {
      const spSorted = [...sp.values()].sort((a, b) => b - a),
        epSorted = {};
      for (const [i, x] of ex) (epSorted[C[i].meter] ??= []).push(exPoints(x));
      for (const m in epSorted) epSorted[m].sort((a, b) => b - a);
      let best = null,
        bestG = 0,
        bestS = 0;
      for (const r of cand) {
        const v = r[col],
          x = r[xcol] / 100,
          oldV = sp.get(r.i) ?? 0,
          oldX = ex.get(r.i);
        if (v <= oldV && x <= (oldX ?? 0)) continue;
        const gs = topDelta(spSorted, TOPN, oldV, v);
        let g = gs;
        const n = SLOTS[r.meter];
        if (n)
          g += topDelta(
            epSorted[r.meter] ?? [],
            n,
            oldX === undefined ? 0 : exPoints(oldX),
            exPoints(Math.max(x, oldX ?? 0)),
          );
        if (g > bestG) {
          best = r;
          bestG = g;
          bestS = gs;
        }
      }
      if (!best) break;
      sp.set(best.i, Math.max(best[col], sp.get(best.i) ?? 0));
      ex.set(best.i, Math.max(best[xcol] / 100, ex.get(best.i) ?? 0));
      cum += bestG;
      cumSp += bestS;
      const after = [...sp.values()].sort((a, b) => b - a);
      steps.push({
        i: best.i,
        gain: Math.round(bestG),
        cum: Math.round(cum),
        cumSp: Math.round(cumSp),
        floor: after.length >= TOPN ? after[TOPN - 1] : 0,
        rank: rankAt(rankingPoints + cum),
      });
    }
    return steps;
  }

  const rankingPoints = self?.rankingPoints ?? Math.round(songPts + epTotal);
  const others = (leaderboard ?? [])
    .filter(e => e.id !== selfId)
    .map(e => e.rankingPoints)
    .sort((a, b) => b - a);
  const rankAt = p => 1 + others.filter(v => v > p).length;

  return {
    theta,
    delta,
    tNow,
    rows,
    plan,
    summary: {
      n_played: me.length,
      song_points: self?.songPoints ?? songPts,
      ex_points: self?.exPoints ?? epTotal,
      ranking_points: rankingPoints,
      rank: rankAt(rankingPoints),
      n_entrants: others.length + 1,
      cutoff75: cutoff,
      latest: me.length ? new Date(Math.max(...me.map(s => s.date.getTime()))) : null,
      t_cons_date: new Date(t0 + (tCons + model.tmean) * YEAR_S * 1000),
    },
  };
}
