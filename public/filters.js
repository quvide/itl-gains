import { $, esc, NARROW } from "./util.js";
import { S } from "./state.js";
import { cellRange, histSlider, pill, choiceList, sortCaret, closeIcon } from "./components.js";
import { COLS, DEFAULT_COLS, colLabel } from "./columns.js";

const PASSED = ["All", "Passed", "Not passed"];
const ctl = {};
let syncSort = () => {},
  filterState = () => null,
  openFilter = () => {},
  relabel = () => {},
  reload = () => {},
  meterBounds = [0, 0];

export const TECH_NAMES = {
  XO: "crossover",
  FS: "footswitch",
  SS: "sideswitch",
  JA: "jack",
  BR: "bracket",
  DS: "doublestep",
  HS: "holdswitch",
  JU: "jump",
  BT: "bracket-tap",
  SJ: "stepjump",
  KS: "kickswitch",
  LX: "lateral crossover",
  MD: "mine dodge",
};
// tech bins per pattern: 0, log-spaced LADDER edges from the 5th to the 95th percentile of the charts that have it, an open top bin
// phones get one row of bins, chosen once at load
const TECH_BINS = NARROW.matches ? 7 : 14;
const LADDER = [0.1, 1, 10, 100].flatMap(d => [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8].map(m => +(m * d).toPrecision(3)));
function techTicks(values) {
  const nz = values.filter(x => x > 0).sort((a, b) => a - b),
    q = p => nz[Math.min(nz.length - 1, Math.floor(p * nz.length))],
    lo = Math.log(Math.max(LADDER[0], q(0.05))),
    hi = Math.log(Math.max(Math.exp(lo), q(0.95))),
    n = TECH_BINS - 1,
    ticks = [0];
  for (let i = 0; i < n; i++) {
    const want = lo + ((hi - lo) * i) / (n - 1),
      prev = ticks.at(-1),
      up = LADDER.filter(x => x > prev);
    ticks.push(up.reduce((a, b) => (Math.abs(Math.log(b) - want) < Math.abs(Math.log(a) - want) ? b : a)));
  }
  return [...ticks, Infinity];
}
const STREAM_TICKS = [0, 1, 4, 8, 12, 16, 24, 32, 48, 64, 96, 128];
const SPEED_TICKS = [0, 60, 80, 100, 120, 130, 140, 150, 160, 170, 180, 200];
const BPM_TICKS = [0, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 220, 240];
const RHY_TICKS = [0, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5];
const AGE_TICKS = [0, 1, 2, 7, 14, 30, 60, 90, 180, Infinity];
const GAIN_TICKS = [0, 1, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

// range filter definitions; ticks are bin edges ending in Infinity, a range [lo, hi] indexes them
const def = (id, label, suffix, val, ticks, param, group = label) => {
  const v = S.M.charts.map(val),
    max = Math.max(...v);
  return {
    id,
    label,
    suffix,
    val,
    param,
    group,
    ticks: [...ticks.filter(x => x <= max), Infinity],
    share: v.filter(x => x > 0).length,
  };
};
// filters on row values (gains, scores) can't be trimmed to the chart data, so their ticks are given as is
const colVal = key => COLS.find(c => c.key === key).val;
const colDef = (id, label, group, ticks, val, extra = {}) => ({
  id,
  col: id,
  label,
  short: label,
  suffix: "",
  val,
  param: id,
  group,
  kind: "col",
  ticks: [...ticks, Infinity],
  ...extra,
});
function rangeDefs() {
  const tech = S.M.tpm_cols
    .map((code, j) => ({
      ...def(code, `${code} ${TECH_NAMES[code] ?? ""}`.trim(), "/min", c => c.tpm[j], []),
      ticks: techTicks(S.M.charts.map(c => c.tpm[j])),
      kind: "tech",
      group: "Tech",
      param: null,
    }))
    .filter(t => t.share)
    .sort((a, b) => b.share - a.share);
  const pts = S.M.charts.map(c => c.Pp + c.Ps),
    psd = S.M.charts.map(c => c.psd * 10).filter(v => !isNaN(v)),
    steps = (lo, hi, by) => Array.from({ length: Math.floor(hi / by) - Math.floor(lo / by) + 1 }, (_, i) => (Math.floor(lo / by) + i) * by),
    gainTicks = GAIN_TICKS.filter(x => x <= Math.max(...pts));
  const gainDef = colDef("gain", "Gain", "Gain", gainTicks, colVal("gain"), {
    kind: "fixed",
    dflt: [1, gainTicks.length],
  });
  const cols = [
    colDef("exgain", "EX gain", "Gains", [0, 0.1, 0.25, 0.5, 1, 2, 5, 10, 50], colVal("exgain")),
    colDef("pgain", "P(gain)", "Gains", [0, 10, 25, 50, 75, 90, 99], r => r.p_gain * 100, { suffix: " %" }),
    colDef("sp", "SP", "Gains", gainTicks, r => r.gain_sp, { pickLabel: "Song Points gain" }),
    colDef("ep", "EP", "Gains", gainTicks, r => r.gain_ep, { pickLabel: "EX Points gain" }),
    colDef("exp", "EX expected", "Score", [0, 70, 75, 80, 85, 88, 90, 92, 94, 96, 98], colVal("exp")),
    colDef("ex", "EX %", "Score", [0, 70, 80, 85, 88, 90, 92, 94, 96, 98, 99], r => (r.played ? r.ex_now : null)),
    colDef("passes", "Passes", "Score", [0, 1, 2, 3, 5, 10, 20], r => r.passes ?? 0),
    { ...def("rhy", "Rhythm", "", c => c.rhy, RHY_TICKS, "rhythm", "Chart"), col: "rhy", kind: "col", short: "Rhythm" },
    { ...def("bpm", "BPM", "", c => c.bpm, BPM_TICKS, "bpm", "Chart"), col: "bpm", kind: "col", short: "BPM" },
    colDef("psd", "mPSD", "Chart", steps(Math.min(...psd), Math.max(...psd), 10), r => r.psd * 10),
    colDef("pts", "Points", "Chart", steps(Math.min(...pts), Math.max(...pts), 1000), r => r.points, {
      pickLabel: "Max points",
      param: "points",
    }),
  ];
  // stream in 16th-equivalents: amount = rows in runs / 16, speed = 15 × rows per second, so 8ths at 180 count as 16ths at 90
  const fixed = [
    { ...def("se", "16th-eq measures", " meas.", c => c.se, STREAM_TICKS, "stream", "Stream"), col: "stream" },
    { ...def("sb", "16th-eq BPM", " bpm", c => c.sb, SPEED_TICKS, "speed", "Stream"), col: "stream" },
    // score age comes from entrant data, not the model; unplayed rows count as older than any score
    {
      id: "age",
      label: "Days ago",
      suffix: " d ago",
      val: r => (r.date ? (Date.now() - r.date) / 864e5 : Infinity),
      param: "age",
      group: "Date",
      col: "date",
      ticks: AGE_TICKS,
    },
  ].map(d => ({ kind: "fixed", ...d }));
  fixed.unshift(gainDef);
  return { tech, fixed, cols, byId: new Map([...tech, ...fixed, ...cols].map(d => [d.id, d])) };
}

const full = d => [0, d.ticks.length - 1];
const dflt = d => d.dflt ?? full(d);
const isFull = (d, [lo, hi]) => lo === 0 && hi === d.ticks.length - 1;
const isDflt = (d, [lo, hi]) => lo === dflt(d)[0] && hi === dflt(d)[1];
// rows without a value (EX % of an unplayed chart) only pass an unrestricted range
const inRange = (r, { id, r: [lo, hi] }) => {
  const d = S.DEF.byId.get(id);
  if (isFull(d, [lo, hi])) return true;
  const v = d.val(r);
  if (v == null) return false;
  return v >= d.ticks[lo] && (hi === d.ticks.length - 1 || v < d.ticks[hi]);
};
const rangeText = (d, [lo, hi]) => {
  const t = d.ticks,
    n = t.length - 1;
  return isFull(d, [lo, hi])
    ? "any"
    : lo === 0
      ? `< ${t[hi]}${d.suffix}`
      : hi === n
        ? `≥ ${t[lo]}${d.suffix}`
        : `${t[lo]}–${t[hi]}${d.suffix}`;
};
const rangeParam = (d, [lo, hi]) => `${d.ticks[lo]}-${hi >= d.ticks.length - 1 ? "" : d.ticks[hi]}`;
const parseRange = (d, s) => {
  const [, lo, hi] = s?.match(/^([\d.]*)-([\d.]*)$/) ?? [];
  if (lo == null) return null;
  const at = v => (v === "" ? null : d.ticks.findIndex(y => y >= parseFloat(v)));
  return [at(lo) ?? 0, at(hi) ?? d.ticks.length - 1];
};

function defaults() {
  const ms = S.M.charts.map(c => c.meter);
  meterBounds = [Math.min(...ms), Math.max(...ms)];
  return {
    keyword: "",
    meter: [...meterBounds],
    passed: "All",
    ranges: S.DEF.fixed.map(d => ({ id: d.id, r: dflt(d) })),
  };
}
// filters in the URL: keyword, minMeter, maxMeter, passed, gain, stream, speed, age, one param per added column filter
// (rhythm=1-2, bpm=140-180, sp=1-, …; present = pill shown), tech (XO:lo-hi,…)
function readFilters() {
  const p = new URLSearchParams(location.search),
    num = (k, d) => {
      const v = parseFloat(p.get(k));
      return isNaN(v) ? d : v;
    };
  const fixed = S.DEF.fixed.map(d => ({ id: d.id, r: parseRange(d, p.get(d.param)) ?? dflt(d) }));
  const cols = S.DEF.cols.filter(d => p.has(d.param)).map(d => ({ id: d.id, r: parseRange(d, p.get(d.param)) ?? full(d) }));
  const tech = (p.get("tech") ?? "")
    .split(",")
    .map(x => {
      const [, code, rest] = x.match(/^([A-Z]{2}):(.*)$/) ?? [],
        d = S.DEF.tech.find(y => y.id === code),
        r = d && parseRange(d, rest);
      return r ? { id: code, r } : null;
    })
    .filter(Boolean);
  return {
    keyword: p.get("keyword") ?? S.F.keyword,
    meter: [num("minMeter", S.F.meter[0]), num("maxMeter", S.F.meter[1])],
    passed: { yes: "Passed", no: "Not passed" }[p.get("passed")] ?? "All",
    ranges: [...fixed, ...cols, ...tech],
  };
}
function writeFilters(f) {
  const u = new URL(location.href),
    p = u.searchParams;
  ["keyword", "minMeter", "maxMeter", "passed", "tech", ...[...S.DEF.fixed, ...S.DEF.cols].map(d => d.param)].forEach(k =>
    p.delete(k),
  );
  if (f.keyword) p.set("keyword", f.keyword);
  if (f.meter[0] !== S.F.meter[0]) p.set("minMeter", f.meter[0]);
  if (f.meter[1] !== S.F.meter[1]) p.set("maxMeter", f.meter[1]);
  if (f.passed !== "All") p.set("passed", f.passed === "Passed" ? "yes" : "no");
  const tech = [];
  for (const x of f.ranges) {
    const d = S.DEF.byId.get(x.id);
    if (d.kind === "fixed") {
      if (!isDflt(d, x.r)) p.set(d.param, rangeParam(d, x.r));
    } else if (d.kind === "col") p.set(d.param, rangeParam(d, x.r));
    else tech.push(`${x.id}:${rangeParam(d, x.r)}`);
  }
  if (tech.length) p.set("tech", tech.join(","));
  history.replaceState(history.state, "", u);
}

// filter pills: one per filter, each opening a popover; Tech holds every tech-pattern slider; "+ Filter" adds a column
// pill; Columns sits at the far
// right. At phone width the pills after the search box scroll sideways in one row.
export function buildFilters(onChange) {
  S.DEF = rangeDefs();
  S.F = defaults();
  S.applied = readFilters();
  const row = $("filterRow"),
    resetBtn = document.createElement("button");
  let queued = 0;
  const apply = () => {
    queued = 0;
    S.applied = {
      keyword: ctl.keyword.value.trim(),
      meter: ctl.meter.get(),
      passed: ctl.passed,
      ranges: [...ctl.fixed, ...ctl.added, ...ctl.tech].map(x => ({ id: x.d.id, r: x.h.get() })),
    };
    writeFilters(S.applied);
    labels();
    onChange();
  };
  const schedule = () => {
    queued ||= requestAnimationFrame(apply);
  };

  ctl.keyword = Object.assign(document.createElement("input"), {
    type: "search",
    className: "ant-input pill-search",
    placeholder: "Search title",
    value: S.applied.keyword,
    spellcheck: false,
  });
  ctl.keyword.setAttribute("aria-label", "Search title");
  ctl.keyword.addEventListener("input", schedule);

  // the filter state keeps meters, not cell indices
  const m0 = meterBounds[0],
    meterCells = cellRange({
      label: "Block",
      cells: Array.from({ length: meterBounds[1] - m0 + 1 }, (_, k) => String(k + m0)),
      value: S.applied.meter.map(m => m - m0),
      text: ([a, b]) => (a === b ? `${a + m0}` : `${a + m0}–${b + m0}`),
      onChange: schedule,
    });
  ctl.meter = {
    el: meterCells.el,
    get: () => meterCells.get().map(k => k + m0),
    set: v => meterCells.set(v.map(m => m - m0)),
    counts: meterCells.counts,
  };
  const meterPill = pill({ content: ctl.meter.el });

  ctl.passed = S.applied.passed;
  const passedList = choiceList({
    options: PASSED.map(x => ({ label: x, value: x })),
    value: ctl.passed,
    onPick: v => {
      ctl.passed = v;
      passedList.set(v);
      passedPill.close();
      schedule();
    },
  });
  const passedPill = pill({ content: passedList.el });

  const slider = (d, r) =>
    histSlider({
      label: d.label,
      ticks: d.ticks,
      value: r,
      text: v => rangeText(d, v),
      capFirst: d.kind === "tech" || d.group === "Stream",
      onChange: schedule,
    });
  const rangeCtl = (d, r, onRemove) => {
    const h = slider(d, r);
    return { d, h, p: pill({ content: h.el, removeLabel: `Remove ${d.label} filter`, onRemove }) };
  };
  const rangeOf = id => S.applied.ranges.find(x => x.id === id)?.r;
  // fixed filters sharing a group share one pill
  ctl.groups = [...new Set(S.DEF.fixed.map(d => d.group))].map(name => {
    const items = S.DEF.fixed.filter(d => d.group === name).map(d => ({ d, h: slider(d, rangeOf(d.id) ?? dflt(d)) })),
      box = document.createElement("div");
    box.className = "pill-stack";
    box.append(...items.map(x => x.h.el));
    return { name, items, p: pill({ content: box }) };
  });
  ctl.fixed = ctl.groups.flatMap(g => g.items);

  ctl.tech = [];
  const techBox = document.createElement("div"),
    techPill = pill({ content: techBox });
  techBox.className = "pill-stack";
  const addTech = (id, r) => {
    const d = S.DEF.byId.get(id),
      h = slider(d, r),
      x = { d, h, el: h.el };
    h.el.insertAdjacentHTML("beforeend", `<button type="button" class="pill-x tech-x" aria-label="Remove ${esc(d.label)} filter">${closeIcon()}</button>`);
    h.el.querySelector(".tech-x").onclick = () => {
      ctl.tech = ctl.tech.filter(y => y !== x);
      drawTech();
      techBox.querySelector("button")?.focus();
      schedule();
    };
    ctl.tech.push(x);
  };
  const drawTech = () => {
    const free = S.DEF.tech.filter(d => !ctl.tech.some(x => x.d === d)),
      add = document.createElement("div");
    add.className = "add-menu";
    if (free.length) {
      const h = document.createElement("div");
      h.className = "add-group";
      h.textContent = ctl.tech.length ? "Add pattern" : "Pattern";
      const pickTech = id => {
        addTech(id, full(S.DEF.byId.get(id)));
        drawTech();
        ctl.tech.at(-1).el.querySelector(".cell")?.focus();
        schedule();
      };
      add.append(h, choiceList({ options: free.map(d => ({ label: d.label, value: d.id })), value: null, checks: false, onPick: pickTech }).el);
    }
    techBox.replaceChildren(...ctl.tech.map(x => x.el), add);
  };
  const setTech = ranges => {
    ctl.tech = [];
    ranges.filter(x => S.DEF.byId.get(x.id).kind === "tech").forEach(x => addTech(x.id, x.r));
    drawTech();
  };

  ctl.added = [];
  const addRange = (id, r, openIt) => {
    const x = rangeCtl(S.DEF.byId.get(id), r, () => {
      ctl.added = ctl.added.filter(y => y !== x);
      x.p.el.remove();
      drawAdd();
      schedule();
    });
    ctl.added.push(x);
    addPill.el.before(x.p.el);
    if (openIt) reveal(x.p);
  };
  const addBox = document.createElement("div"),
    addPill = pill({ content: addBox, className: "add" });
  const pick = id => {
    addPill.close();
    addRange(id, full(S.DEF.byId.get(id)), true);
    drawAdd();
    schedule();
  };
  addPill.set("+ Filter");
  const drawAdd = () => {
    const free = S.DEF.cols.filter(d => !ctl.added.some(x => x.d === d));
    addBox.className = "add-menu";
    addBox.replaceChildren(
      ...[...new Set(free.map(d => d.group))].flatMap(g => {
        const h = document.createElement("div");
        h.className = "add-group";
        h.textContent = g;
        const opts = free.filter(d => d.group === g).map(d => ({ label: d.pickLabel ?? d.label, value: d.id }));
        return [h, choiceList({ options: opts, value: null, checks: false, onPick: pick }).el];
      }),
    );
    addPill.el.hidden = !free.length;
  };
  // the bar may be scrolled away (header funnels) or sideways (phone strip)
  const reveal = p => {
    p.el.scrollIntoView({ block: "nearest", inline: "nearest" });
    p.open();
  };
  // pills and funnels show "on" whenever a filter hides rows, default or not; Reset compares with the defaults
  const meterOn = () => {
    const m = ctl.meter.get();
    return m[0] !== meterBounds[0] || m[1] !== meterBounds[1];
  };
  const meterMoved = () => {
    const m = ctl.meter.get();
    return m[0] !== S.F.meter[0] || m[1] !== S.F.meter[1];
  };
  // header funnels: null = column has no filter, else whether it filters anything
  filterState = key => {
    if (key === "diff") return meterOn();
    if (key === "tech") return ctl.tech.some(x => !isFull(x.d, x.h.get()));
    const g = ctl.groups.find(g => g.items.some(x => x.d.col === key));
    if (g) return g.items.some(x => !isFull(x.d, x.h.get()));
    const d = S.DEF.cols.find(d => d.col === key);
    if (!d) return null;
    const x = ctl.added.find(y => y.d === d);
    return !!x && !isFull(d, x.h.get());
  };
  openFilter = key => {
    if (key === "diff") return reveal(meterPill);
    if (key === "tech") return reveal(techPill);
    const g = ctl.groups.find(g => g.items.some(x => x.d.col === key));
    if (g) return reveal(g.p);
    const d = S.DEF.cols.find(d => d.col === key),
      x = ctl.added.find(y => y.d === d);
    if (x) return reveal(x.p);
    addRange(d.id, full(d), true);
    drawAdd();
    schedule();
  };

  const colKeys = COLS.filter(c => !c.hidden);
  const colList = choiceList({
    options: colKeys.map(c => ({ label: c.pickLabel ?? c.label, value: c.key, disabled: !!c.alwaysShow })),
    value: S.selectedCols,
    multiple: true,
    onPick: k => {
      setCols(
        S.selectedCols.includes(k)
          ? S.selectedCols.filter(x => x !== k)
          : COLS.filter(c => c.key === k || S.selectedCols.includes(c.key)).map(c => c.key),
      );
    },
  });
  const colReset = Object.assign(document.createElement("button"), {
    type: "button",
    className: "choice-reset",
    textContent: "Reset to default",
  });
  colReset.onclick = () => setCols([...DEFAULT_COLS]);
  const colBox = document.createElement("div");
  colBox.append(colList.el, colReset);
  const colPill = pill({ content: colBox, className: "cols" });
  const setCols = v => {
    S.selectedCols = v;
    try {
      localStorage.setItem("columns", JSON.stringify(v));
    } catch {}
    colList.set(v);
    labels();
    onChange();
  };

  // sort pill for the phone list, which has no header row; picking the current sort flips its direction
  const sortCols = COLS.filter(c => c.sortable);
  const sortList = choiceList({
    options: sortCols.map(c => ({ label: colLabel(c), value: c.key })),
    value: S.sort.key,
    onPick: k => {
      const c = sortCols.find(x => x.key === k);
      S.sort =
        S.sort.key === k
          ? { key: k, dir: S.sort.dir === "asc" ? "desc" : "asc" }
          : { key: k, dir: c.firstDir ?? "desc" };
      sortPill.close();
      onChange();
    },
  });
  const sortPill = pill({ content: sortList.el, className: "sort" });
  syncSort = () => {
    const c = sortCols.find(x => x.key === S.sort.key);
    sortPill.set(`<b>Sort</b> ${c ? esc(colLabel(c)) : ""} ${sortCaret(S.sort.dir)}`, false);
    sortList.set(S.sort.key);
  };

  resetBtn.type = "button";
  resetBtn.className = "ant-btn-link";
  resetBtn.textContent = "Reset";
  resetBtn.onclick = () => {
    ctl.keyword.value = "";
    ctl.meter.set(S.F.meter);
    ctl.passed = "All";
    passedList.set("All");
    ctl.fixed.forEach(x => x.h.set(dflt(x.d)));
    ctl.added.forEach(x => x.p.el.remove());
    ctl.added = [];
    setTech([]);
    drawAdd();
    apply();
  };

  const labels = () => {
    const m = ctl.meter.get();
    meterPill.set(`<b>Block</b> ${m[0] === m[1] ? m[0] : `${m[0]}–${m[1]}`}`, meterOn());
    passedPill.set(`<b>Passed</b> ${esc(ctl.passed)}`, ctl.passed !== "All");
    const searching = !!ctl.keyword.value.trim();
    row.classList.toggle("searching", searching);
    strip.querySelectorAll(".pill:not(.sort):not(.cols) > .pill-main").forEach(b => {
      b.title = searching ? "Paused while searching" : "";
    });
    ctl.groups.forEach(g => {
      const on = g.items.filter(x => !isFull(x.d, x.h.get()));
      g.p.set(
        `<b>${g.name}</b> ${on.length ? on.map(x => rangeText(x.d, x.h.get())).join(" ") : "any"}`,
        on.length > 0,
      );
    });
    techPill.set(
      `<b>Tech</b> ${ctl.tech.length ? ctl.tech.map(x => `${x.d.id} ${rangeText(x.d, x.h.get()).replace("/min", "")}`).join(" ") : "any"}`,
      ctl.tech.some(x => !isFull(x.d, x.h.get())),
    );
    ctl.added.forEach(x => x.p.set(`<b>${esc(x.d.short ?? x.d.id)}</b> ${rangeText(x.d, x.h.get())}`, true));
    colPill.set(`<b>Columns</b> ${S.selectedCols.length} of ${colKeys.length}`, false);
    colReset.hidden =
      S.selectedCols.length === DEFAULT_COLS.length && DEFAULT_COLS.every(k => S.selectedCols.includes(k));
    resetBtn.hidden = !(
      ctl.keyword.value.trim() ||
      meterMoved() ||
      ctl.passed !== "All" ||
      ctl.added.length ||
      ctl.tech.length ||
      ctl.fixed.some(x => !isDflt(x.d, x.h.get()))
    );
  };
  relabel = labels;
  reload = () => {
    S.applied = readFilters();
    ctl.keyword.value = S.applied.keyword;
    ctl.meter.set(S.applied.meter);
    ctl.passed = S.applied.passed;
    passedList.set(ctl.passed);
    ctl.fixed.forEach(x => x.h.set(rangeOf(x.d.id) ?? dflt(x.d)));
    ctl.added.forEach(x => x.p.el.remove());
    ctl.added = [];
    S.applied.ranges.filter(x => S.DEF.byId.get(x.id).kind === "col").forEach(x => addRange(x.id, x.r, false));
    setTech(S.applied.ranges);
    drawAdd();
    labels();
    onChange();
  };
  const strip = document.createElement("div");
  strip.className = "pill-strip";
  strip.append(sortPill.el, meterPill.el, passedPill.el, ...ctl.groups.flatMap(g => (g.name === "Stream" ? [techPill.el, g.p.el] : [g.p.el])), addPill.el, resetBtn, colPill.el);
  row.append(ctl.keyword, strip);
  S.applied.ranges.filter(x => S.DEF.byId.get(x.id).kind === "col").forEach(x => addRange(x.id, x.r, false));
  setTech(S.applied.ranges);
  drawAdd();
  labels();
  syncSort();
}
export const sortChanged = () => syncSort();
export const colFilterState = key => filterState(key);
export const openColFilter = key => openFilter(key);
// back/forward: controls follow the URL again
export const reloadFilters = () => reload();

// the default Block range ends one above the entrant's hardest pass; a range the user has moved stays
export function setMeterDefault(maxPassed) {
  const hi = maxPassed == null ? meterBounds[1] : Math.min(meterBounds[1], Math.max(meterBounds[0], maxPassed + 1));
  const untouched = S.applied.meter[0] === S.F.meter[0] && S.applied.meter[1] === S.F.meter[1];
  S.F.meter = [meterBounds[0], hi];
  if (untouched) {
    S.applied.meter = [...S.F.meter];
    ctl.meter.set(S.F.meter);
  }
  writeFilters(S.applied);
  relabel();
}

// first filter that hides the row, as its pill reads; null when it passes them all
function hiddenBy(r) {
  const f = S.applied;
  if (r.meter < f.meter[0] || r.meter > f.meter[1])
    return `Block ${f.meter[0] === f.meter[1] ? f.meter[0] : `${f.meter[0]}–${f.meter[1]}`}`;
  if ((f.passed === "Passed" && !r.played) || (f.passed === "Not passed" && r.played)) return `Passed: ${f.passed}`;
  const x = f.ranges.find(x => !inRange(r, x));
  if (!x) return null;
  const d = S.DEF.byId.get(x.id);
  return `${d.kind === "fixed" ? d.group : (d.short ?? d.id)} ${rangeText(d, x.r)}`;
}
// pool = rows passing the filters (the plan runs on these); rows = what the list shows. A title search is a lookup,
// so it shows every match and S.hiddenBy notes the filter each one would otherwise fail. Also refreshes the histograms.
export function filterRows(all) {
  const f = S.applied,
    kw = f.keyword.toLowerCase();
  const anyMeter = all.filter(r => !(f.passed === "Passed" && !r.played) && !(f.passed === "Not passed" && r.played)),
    base = anyMeter.filter(r => r.meter >= f.meter[0] && r.meter <= f.meter[1]);
  const pool = base.filter(r => f.ranges.every(x => inRange(r, x)));
  S.hiddenBy = new Map();
  let rows = pool;
  if (kw) {
    rows = all.filter(r => `${r.title} ${r.subtitle}`.toLowerCase().includes(kw));
    for (const r of rows) {
      const why = hiddenBy(r);
      if (why) S.hiddenBy.set(r, why);
    }
  }
  const mc = new Array(meterBounds[1] - meterBounds[0] + 1).fill(0);
  for (const r of anyMeter) if (f.ranges.every(x => inRange(r, x))) mc[r.meter - meterBounds[0]]++;
  ctl.meter.counts(mc);
  // each histogram counts the charts that pass every other filter
  [...ctl.fixed, ...ctl.added, ...ctl.tech].forEach(({ d, h }) => {
    const counts = new Array(d.ticks.length - 1).fill(0);
    for (const r of base)
      if (f.ranges.every(x => x.id === d.id || inRange(r, x))) {
        const v = d.val(r);
        if (v == null) continue;
        let k = 0;
        while (k < counts.length - 1 && v >= d.ticks[k + 1]) k++;
        counts[k]++;
      }
    h.counts(counts);
  });
  return { rows, pool };
}
