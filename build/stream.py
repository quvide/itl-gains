"""Simply Love's stream convention (SL-ChartParserHelpers.lua): a measure with >= 16 note rows is stream.
Rows with a tap, hold or roll head count once; mines, lifts, fakes and warped notes do not."""
import json
import numpy as np

def notes_per_measure(notes):
    beats = {n[0] for n in notes if n[3] in "THR" and not n[6] and not n[7]}
    if not beats: return np.zeros(0, int)
    m = np.floor(np.array(sorted(beats)) / 4 + 1e-9).astype(int)
    return np.bincount(m)

def segments(npm, threshold=16):
    """[(size, is_break)] in order; a 1-measure gap splits two runs without becoming a break, as in GetStreamSequences."""
    idx = np.flatnonzero(npm >= threshold)
    if not len(idx): return []
    out = []
    if idx[0] >= 2: out.append((int(idx[0]), True))
    start = idx[0]
    for a, b in zip(idx, list(idx[1:]) + [None]):
        if b == a + 1: continue
        out.append((int(a - start + 1), False))
        gap = (b if b is not None else len(npm)) - a - 1
        if gap >= 2: out.append((int(gap), True))
        start = b
    return out

def breakdown(segs):
    """SL minimization level 1, e.g. 20-30-10|16/4: breaks of <= 4 measures '-', < 32 '/', else '|'; no leading or trailing break."""
    text = []
    for i, (n, brk) in enumerate(segs):
        if brk:
            if 0 < i < len(segs) - 1: text.append("-" if n <= 4 else "/" if n < 32 else " | ")
        else:
            if i and not segs[i - 1][1]: text.append("-")
            text.append(str(n))
    return "".join(text)

def sl_stream(notes):
    segs = segments(notes_per_measure(notes))
    return sum(n for n, b in segs if not b), breakdown(segs)

def eq16(notes, min_rows=8, min_run=4):
    """16th-equivalent stream: runs of >= min_run measures whose notes fill an even grid of >= min_rows slots (8ths, 12ths, 16ths, ...).
    Returns (measures = rows in runs / 16, bpm = row-weighted median of 15 * rows per second per measure), so 8ths at 180 count as 16ths at 90."""
    rows = sorted({(n[0], n[1]) for n in notes if n[3] in "THR" and not n[6] and not n[7]})
    if not rows: return 0.0, 0
    beats = np.array([b for b, _ in rows]); sec = np.array([s for _, s in rows])
    meas = np.floor(beats / 4 + 1e-9).astype(int)
    on = np.zeros(meas.max() + 1, bool)
    for m in np.unique(meas):
        b = beats[meas == m] - 4 * m
        on[m] = len(b) >= min_rows and np.allclose(b, np.arange(len(b)) * 4 / len(b), atol=1e-3)
    meas_bpm, i = [], 0
    while i < len(on):
        if not on[i]: i += 1; continue
        j = i
        while j < len(on) and on[j]: j += 1
        if j - i >= min_run:
            for m in range(i, j):
                t = sec[meas == m]
                meas_bpm.append((15 * (len(t) - 1) / (t[-1] - t[0]), len(t)))
        i = j
    if not meas_bpm: return 0.0, 0
    meas_bpm.sort()
    n_tot = sum(n for _, n in meas_bpm)
    acc = 0
    for bpm, n in meas_bpm:
        acc += n
        if 2 * acc >= n_tot: return round(n_tot / 16, 1), round(bpm)

def stream_by_hash(jsonl):
    """hash -> (SL stream measures, SL breakdown, 16th-eq measures, 16th-eq bpm) for every chart in a chart-difficulty charts jsonl"""
    out = {}
    for line in open(jsonl):
        r = json.loads(line)
        if "error" not in r: out[r["hash"]] = (*sl_stream(r["notes"]), *eq16(r["notes"]))
    return out
