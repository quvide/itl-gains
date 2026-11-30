"""Chart feature table from the extraction JSONL (notes + parity engine output).

Three feature families, each usable alone or together:
  density_*  / rhythm_*  : note timing only (what a density-based estimator sees)
  move_* / tech_*         : from the libparity reading (feet, tech categories, facing); cost_* only when the dump carries the
                            reference-only edge costs (extract.ts with EXTRACT_INTERNALS=1)
  strain_*                : a small MinaCalc/osu!-style strain aggregator over the above
All computations are deterministic (pure functions of the chart; no RNG).
"""
import json, math, sys
import numpy as np, pandas as pd

PAD = {0: (-1.0, 0.0), 1: (0.0, -1.0), 2: (0.0, 1.0), 3: (1.0, 0.0)}  # L D U R
TECHS = ["XO", "FS", "SS", "JA", "BR", "DS", "HS", "JU", "BT", "SJ", "KS", "LX", "MD"]
ERRS = ["DS", "FS", "AM"]
COST_KEYS = ["DOUBLESTEP", "BRACKETJACK", "JACK", "JUMP", "BRACKETTAP", "XO_BR", "HOLDSWITCH", "HOLD_RELEASE", "FOOTSWITCH",
             "MISSED_FOOTSWITCH", "DISTANCE", "SPIN", "SIDESWITCH", "XO_ENTRY", "XO_STAY", "XO_REVERSAL", "ROTATION_TWIST",
             "TWISTED_FOOT", "CROWDED_BRACKET", "MINE", "TOTAL"]

def pct(a, q):
    return float(np.percentile(a, q)) if len(a) else 0.0

def weighted_sum_sorted(vals, decay=0.9):
    """osu!-style aggregation: sort strains descending, weight by decay^i."""
    v = np.sort(np.asarray(vals, dtype=float))[::-1]
    if len(v) == 0: return 0.0
    w = decay ** np.arange(len(v))
    return float((v * w).sum())

def bpm_at(bpms, beat):
    cur = bpms[0][1] if bpms else 120.0
    for b, v in bpms:
        if b <= beat + 1e-9: cur = v
        else: break
    return cur

MINE_DODGE_WINDOW = 1.0

def mine_dodges(R, mines):
    """Mines a foot has to get out of the way of: the foot whose last step was on the mine's panel would still be standing there,
    because its next step is on that same panel or more than MINE_DODGE_WINDOW away. A mine the foot leaves anyway (next step
    elsewhere, soon) is a guide mine and costs nothing; fake mines cannot be hit."""
    steps = {"L": [], "R": []}
    for r in R:
        for c, ft in enumerate(r["f"]):
            if ft in steps: steps[ft].append((r["s"], c))
    n = 0
    for m in mines:
        if m[6]: continue
        t, col = m[1], m[2]
        for ft, seq in steps.items():
            before = [x for x in seq if x[0] < t - 1e-4]
            if not before or before[-1][1] != col: continue
            after = [x for x in seq if x[0] > t + 1e-4]
            if not after or after[0][0] - t > MINE_DODGE_WINDOW or after[0][1] == col: n += 1
            break
    return n

def chart_features(rec):
    f = {}
    notes = [n for n in rec["notes"] if n[3] != "M" and not n[6]]  # [beat, sec, col, type, hold, quant, fake, warped]
    mines = [n for n in rec["notes"] if n[3] == "M"]
    if len(notes) < 8:
        return None
    sec = np.array([n[1] for n in notes]); beat = np.array([n[0] for n in notes]); col = np.array([n[2] for n in notes])
    t0, t1 = sec.min(), sec.max()
    dur = max(t1 - t0, 1.0)
    f["n_notes"] = len(notes); f["n_mines"] = len(mines); f["duration"] = dur
    f["n_holds"] = sum(1 for n in notes if n[3] == "H"); f["n_rolls"] = sum(1 for n in notes if n[3] == "R")
    f["hold_seconds"] = float(sum(n[4] * 60.0 / bpm_at(rec["bpms"], n[0]) for n in notes if n[4] > 0))
    # rows (simultaneous notes)
    rows = {}
    for n in notes: rows.setdefault(round(n[0], 4), []).append(n)
    row_beats = sorted(rows); row_secs = np.array([rows[b][0][1] for b in row_beats])
    sizes = np.array([len(rows[b]) for b in row_beats])
    f["n_rows"] = len(row_beats); f["n_jumps"] = int((sizes == 2).sum())
    # footing-agnostic repeat speed (E19): consecutive single-note rows on one column, 1/gap averaged over all row gaps
    gaps = np.maximum(np.diff(row_secs), 0.03); rcols = [rows[b][0][2] for b in row_beats]
    rep = np.array([sizes[i] == 1 and sizes[i - 1] == 1 and rcols[i] == rcols[i - 1] for i in range(1, len(row_beats))], dtype=float)
    f["move_colrep_speed_mean"] = float((rep / gaps).mean()) if len(gaps) else 0.0
    f["jump_frac"] = f["n_jumps"] / max(len(row_beats), 1)
    f["hold_frac"] = (f["n_holds"] + f["n_rolls"]) / len(notes); f["mine_per_min"] = len(mines) / dur * 60

    # ---- density ----
    bins = np.floor(sec - t0).astype(int); d1 = np.bincount(bins, minlength=int(dur) + 1).astype(float)
    f["density_nps_mean"] = len(notes) / dur
    f["density_nps_peak1"] = float(d1.max())
    k = 5; d5 = np.convolve(d1, np.ones(k) / k, mode="valid") if len(d1) >= k else d1
    f["density_nps_peak5"] = float(d5.max())
    k = 20; d20 = np.convolve(d1, np.ones(k) / k, mode="valid") if len(d1) >= k else d1
    f["density_nps_peak20"] = float(d20.max())
    nz = d1[d1 > 0]
    for q in (50, 75, 90, 95): f[f"density_p{q}"] = pct(nz, q)
    f["density_top10_mean"] = float(np.sort(nz)[-max(1, len(nz) // 10):].mean()) if len(nz) else 0.0
    f["density_active_frac"] = float((d1 > 0).mean())
    f["density_cv"] = float(nz.std() / nz.mean()) if len(nz) and nz.mean() > 0 else 0.0
    # ---- rhythm / timing ----
    ioi = np.diff(row_secs); ioi = ioi[ioi > 1e-4]
    f["rhythm_ioi_median"] = float(np.median(ioi)) if len(ioi) else 1.0
    f["rhythm_ioi_p5"] = pct(ioi, 5); f["rhythm_ioi_min"] = float(ioi.min()) if len(ioi) else 1.0
    f["rhythm_stream_bpm_equiv"] = 15.0 / f["rhythm_ioi_median"]  # BPM at which the median gap is a 16th
    f["rhythm_burst_bpm_equiv"] = 15.0 / max(f["rhythm_ioi_p5"], 1e-3)
    quants = np.array([n[5] for n in notes])
    for q in (4, 8, 12, 16, 24, 32): f[f"rhythm_q{q}_frac"] = float((quants == q).mean())
    f["rhythm_qother_frac"] = float((~np.isin(quants, [4, 8, 12, 16, 24, 32])).mean())
    f["rhythm_offgrid8_frac"] = float((quants > 8).mean())
    f["rhythm_triplet_frac"] = float(np.isin(quants, [12, 24, 48]).mean())
    # IOI ratio changes (osu! rhythm complexity flavour): consecutive gap ratio != 1
    if len(ioi) > 2:
        r = ioi[1:] / ioi[:-1]; chg = np.abs(np.log2(r)) > 0.1
        f["rhythm_change_rate"] = float(chg.mean())
        f["rhythm_nonpow2_change_rate"] = float((chg & (np.abs(np.log2(r) - np.round(np.log2(r))) > 0.1)).mean())
        q_ioi = np.round(np.log2(ioi / f["rhythm_ioi_median"]) * 2) / 2
        vals, cnt = np.unique(q_ioi, return_counts=True); p = cnt / cnt.sum()
        f["rhythm_ioi_entropy"] = float(-(p * np.log2(p)).sum())
    else:
        f["rhythm_change_rate"] = f["rhythm_nonpow2_change_rate"] = f["rhythm_ioi_entropy"] = 0.0
    # tempo
    bpms = rec["bpms"]; nb = np.array([bpm_at(bpms, b) for b in beat])
    vals, cnt = np.unique(np.round(nb, 1), return_counts=True); f["tempo_bpm_mode"] = float(vals[cnt.argmax()])
    f["tempo_bpm_max"] = float(nb.max()); f["tempo_bpm_min"] = float(nb.min())
    f["tempo_n_bpm_changes"] = len(set(round(v, 3) for _, v in bpms)) - 1
    # stream analysis (Simply Love convention: >=16 notes in a 4/4 measure = stream; 12-15 = ... we use 16th at
    # the measure's bpm: measure count of notes >= 16)
    meas = np.floor(beat / 4).astype(int); npm = np.bincount(meas, minlength=meas.max() + 1)
    stream = npm >= 16
    f["stream_measures"] = int(stream.sum()); f["stream_frac"] = float(stream.sum() / max((npm > 0).sum(), 1))
    runs = []; cur = 0
    for s in stream:
        if s: cur += 1
        elif cur: runs.append(cur); cur = 0
    if cur: runs.append(cur)
    f["stream_longest_run"] = max(runs) if runs else 0; f["stream_n_runs"] = len(runs)
    f["stream_total_seconds"] = float(sum(16 * 15.0 / bpm_at(bpms, i * 4) for i, s in enumerate(stream) if s))
    # stream BPM: mode of bpm over stream measures; stamina proxy = stream_measures * bpm-weight
    if stream.any():
        sb = np.array([bpm_at(bpms, i * 4) for i in np.where(stream)[0]]); f["stream_bpm"] = float(np.median(sb))
    else:
        f["stream_bpm"] = 0.0
    f["stream_x_bpm"] = f["stream_measures"] * f["stream_bpm"] / 1000.0

    # ---- movement / parity ----
    R = rec["rows"]; nR = len(R)
    secs_r = np.array([r["s"] for r in R]) if nR else np.array([0.0])
    tc = rec.get("techCounts", {})
    for t in TECHS:
        f[f"tech_{t}"] = tc.get(t, 0); f[f"tech_{t}_pm"] = tc.get(t, 0) / dur * 60
    f["tech_total_pm"] = sum(tc.get(t, 0) for t in TECHS if t != "JU") / dur * 60
    f["tech_total_frac"] = sum(tc.get(t, 0) for t in TECHS if t != "JU") / max(nR, 1)
    ec = {e: 0 for e in ERRS}
    for r in R:
        for e in r["e"]: ec[e] = ec.get(e, 0) + 1
    for e in ERRS: f[f"err_{e}"] = ec[e]
    if "pathCost" in rec:
        costs = {k: 0.0 for k in COST_KEYS}
        for r in R:
            for k, v in r["c"].items():
                if k in costs: costs[k] += v
        for k in COST_KEYS: f[f"cost_{k}_per_row"] = costs[k] / max(nR, 1)
        f["cost_path_per_row"] = rec["pathCost"] / max(nR, 1); f["cost_path_pm"] = rec["pathCost"] / dur * 60
    facings = [r["fc"] for r in R]
    f["move_facing_nonfront_frac"] = sum(1 for x in facings if x != "F") / max(nR, 1)
    f["move_facing_changes_pm"] = sum(1 for a, b in zip(facings, facings[1:]) if a != b) / dur * 60
    # per-foot timing & travel
    last = {"L": None, "R": None}; foot_ioi = {"L": [], "R": []}; travel = {"L": [], "R": []}; speed = []
    jack_ioi = []
    last_col_time = {}
    for r in R:
        feet = r["f"]
        for c, ft in enumerate(feet):
            if ft not in ("L", "R"): continue
            if last[ft] is not None:
                dt = r["s"] - last[ft][0]
                if dt > 1e-4:
                    foot_ioi[ft].append(dt)
                    d = math.dist(PAD[c], PAD[last[ft][1]]); travel[ft].append(d)
                    if d > 0: speed.append(d / dt)
            last[ft] = (r["s"], c)
            if c in last_col_time and r["s"] - last_col_time[c] > 1e-4: jack_ioi.append(r["s"] - last_col_time[c])
            last_col_time[c] = r["s"]
    all_fioi = np.array(foot_ioi["L"] + foot_ioi["R"]); all_travel = np.array(travel["L"] + travel["R"])
    f["move_foot_ioi_median"] = float(np.median(all_fioi)) if len(all_fioi) else 1.0
    f["move_foot_ioi_p5"] = pct(all_fioi, 5); f["move_foot_rate_peak"] = 1.0 / max(f["move_foot_ioi_p5"], 1e-3)
    f["move_travel_per_step"] = float(all_travel.mean()) if len(all_travel) else 0.0
    f["move_travel_pm"] = float(all_travel.sum()) / dur * 60
    f["move_speed_p95"] = pct(np.array(speed), 95); f["move_speed_max"] = float(max(speed)) if speed else 0.0
    # jacks (same column repeated): fastest 5% of same-column gaps that are under 0.5 s
    jk = np.array([x for x in jack_ioi if x < 0.5]); f["move_jack_count"] = len(jk)
    f["move_jack_rate_peak"] = 1.0 / max(pct(jk, 5), 1e-3) if len(jk) else 0.0
    # tech at speed: local density around tech rows
    tech_rows = [i for i, r in enumerate(R) if any(t != "JU" for t in r["t"])]
    if tech_rows:
        loc = []
        for i in tech_rows:
            s = R[i]["s"]; loc.append(((sec >= s - 1) & (sec <= s + 1)).sum() / 2.0)
        loc = np.array(loc); f["tech_local_nps_mean"] = float(loc.mean()); f["tech_local_nps_p90"] = pct(loc, 90)
        f["tech_weighted_nps_sum_pm"] = float(loc.sum()) / dur * 60
    else:
        f["tech_local_nps_mean"] = f["tech_local_nps_p90"] = f["tech_weighted_nps_sum_pm"] = 0.0
    # steps while holding (one foot anchored on a hold while other foot steps)
    active_holds = []; steps_in_hold = 0
    for n in notes:
        if n[4] > 0: active_holds.append((n[1], n[1] + n[4] * 60.0 / bpm_at(bpms, n[0]), n[2]))
    for n in notes:
        if any(a <= n[1] <= b and c != n[2] for a, b, c in active_holds if a < n[1]): steps_in_hold += 1
    f["hold_steps_inside_pm"] = steps_in_hold / dur * 60
    f["move_mine_dodge_pm"] = mine_dodges(R, mines) / dur * 60

    # ---- strain aggregator (heuristic calculator) ----
    # Per-row strain = speed term (1/dt of the moving foot, capped) * (1 + tech multiplier) with exponential decay;
    # skills: speed, tech, movement; sampled per 0.5 s interval (MinaCalc discretisation), aggregated osu!-style.
    tau = 1.5
    sk = {"speed": [], "tech": [], "move": []}
    cur = {"speed": 0.0, "tech": 0.0, "move": 0.0}; prev_s = None
    last_foot = {"L": None, "R": None}
    for r in R:
        s = r["s"]
        if prev_s is not None:
            dec = math.exp(-(s - prev_s) / tau)
            for k in cur: cur[k] *= dec
        dts = []; dist = 0.0
        for c, ft in enumerate(r["f"]):
            if ft in ("L", "R"):
                if last_foot[ft] is not None:
                    dts.append(max(s - last_foot[ft][0], 0.03)); dist += math.dist(PAD[c], PAD[last_foot[ft][1]])
                last_foot[ft] = (s, c)
        sp = (1.0 / min(dts)) if dts else 0.0
        techw = sum(1.0 for t in r["t"] if t in ("XO", "FS", "SS", "DS", "BR", "KS", "BT", "HS")) + 0.5 * ("JA" in r["t"])
        cur["speed"] += sp; cur["tech"] += techw * (1 + sp / 4); cur["move"] += dist * (1 + sp / 4)
        for k in cur: sk[k].append(cur[k])
        prev_s = s
    # sample to 0.5 s intervals: take max within interval
    if nR:
        idx = np.floor((secs_r - secs_r[0]) / 0.5).astype(int)
        for k, series in sk.items():
            series = np.array(series); m = np.zeros(idx.max() + 1)
            np.maximum.at(m, idx, series)
            f[f"strain_{k}_sorted09"] = weighted_sum_sorted(m, 0.9)
            f[f"strain_{k}_p95"] = pct(m, 95); f[f"strain_{k}_mean"] = float(m.mean())
    else:
        for k in sk:
            f[f"strain_{k}_sorted09"] = f[f"strain_{k}_p95"] = f[f"strain_{k}_mean"] = 0.0
    return f

def main(src, dst):
    out = []
    for line in open(src):
        rec = json.loads(line)
        if "error" in rec: continue
        fe = chart_features(rec)
        if fe is None: continue
        meta = {k: rec[k] for k in ["pack", "song", "file", "fileType", "title", "artist", "difficulty", "meter", "description", "credit", "chartName", "hash"]}
        out.append({**meta, **fe})
    df = pd.DataFrame(out)
    df.to_csv(dst, index=False)
    print(df.shape, "->", dst)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
