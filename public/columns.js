import { fmt, f2, esc, itlDate, ago, ITL } from "./util.js";
import { S } from "./state.js";

const CLOCK = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 4.6V8l2.4 1.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// ---------- ITL-style cells ----------
// ×10 so it is not read as a block level
export const psd10 = r => Math.round(r.psd * 10);
// tooltip for a search match the filters would hide
export const rowTip = r => (S.hiddenBy?.has(r) ? `Hidden by ${S.hiddenBy.get(r)}` : "");
export const rowClass = r => {
  const c =
    r.clear === 5 && r.grade === 2
      ? "Quint"
      : r.clear >= 4
        ? "Quad"
        : r.clear === 3
          ? "Fec"
          : r.clear === 2
            ? "Fc"
            : r.clear === 0
              ? "NoPlay"
              : "";
  return "ClearTypeRow" + (c ? " " + c + "Row" : "") + (S.hiddenBy?.has(r) ? " filtered-out" : "");
};
// max points stay beside the title (the in-game search key) unless the Points column is shown
export function titleCell(r, { link = true, pts = !S.selectedCols.includes("pts") } = {}) {
  const icons = `${r.nocmod ? ' <span title="No CMOD">🚫</span>' : ""}${r.unlock ? " " + lockIcon(r) : ""}`;
  const t =
    link && r.chartId
      ? `<a class="itl-link" href="${ITL}/chart/${r.chartId}" target="_blank" rel="noopener">${esc(r.title)}${icons}</a>`
      : `<span>${esc(r.title)}${icons}</span>`;
  let tags = "";
  if (r.gimmick) tags += '<span class="tag dash" title="Lua, attacks or foreground changes">gimmick</span>';
  const body = `${t}${r.subtitle ? ` <span class="secondary">${esc(r.subtitle)}</span>` : ""}${tags}`;
  return pts
    ? `<span class="title-flex"><span class="title-pts" title="Max points">${r.points}</span><span>${body}</span></span>`
    : body;
}
// 🔑 unlocked, 🔒 locked (known from live ITL data), faded 🔓 (the ITL site's unlock-chart marker) when unknown
function lockIcon(r) {
  const u = S.R.locks?.get(r.i);
  if (r.played || u === "unlocked") return "<span>🔑</span>";
  if (u === "locked") return "<span>🔒</span>";
  return '<span class="lock-unknown">🔓</span>';
}
// "FS footswitch: 64 in 13 phrases; BR bracket: 55 in 9 phrases" -> [{code, n, phrases}] (4-measure phrases), most phrases first
export const techItems = r =>
  [...(r.tech_tip ?? "").matchAll(/([A-Z]{2})[^:]*: (\d+) in (\d+) phrases?/g)]
    .map(m => ({ code: m[1], n: +m[2], phrases: +m[3] }))
    .sort((a, b) => b.phrases - a.phrases || b.n - a.n);
const techTip = items =>
  items.length ? "count/phrases\n" + items.map(t => `${t.code} ${t.n}/${t.phrases}`).join(", ") : "";
// three steps by the phrases the tech appears in (about a third of all tech items each)
const techAlpha = phrases => (phrases >= 8 ? 1 : phrases >= 3 ? 0.65 : 0.35);
export const techLine = r =>
  techItems(r)
    .map(t => `<span style="opacity:${techAlpha(t.phrases)}">${t.code}</span>`)
    .join(" ");
export const techCell = r => {
  const items = techItems(r);
  return `<span class="tech" title="${esc(techTip(items))}">${items.length ? techLine(r) : '<span class="dim">–</span>'}</span>`;
};
// ~ marks a chart whose notes sit under more than one BPM
const bpmCell = r => {
  const [lo, hi] = r.bpmr.map(Math.round);
  return lo === hi ? `${lo}` : `<span title="${lo}–${hi}"><span class="dim">~</span>${Math.round(r.bpm)}</span>`;
};
const bdTitle = r => (r.bd ? ` title="${esc(r.bd)}"` : "");
const exPred = r => (S.scen === "main" ? r.ex_pred : r.ex_pred_cons);
const gain = r => (S.scen === "main" ? r.gain_rank : r.gain_rank_cons);
// an unplayed chart gains from 0 to its expected score
const exGain = r => (!r.played ? exPred(r) : S.scen === "main" ? r.ex_gain : r.ex_gain_cons);
const gainCell = g => (g > 0 ? `<span class="gain">+${fmt(g)}</span>` : `<span class="dim">0</span>`);

export const COLS = [
  { key: "n", label: "#", align: "center", hidden: true, cell: (r, i) => i + 1 },
  {
    key: "title",
    label: "Title",
    alwaysShow: true,
    wrap: true,
    sortable: true,
    firstDir: "asc",
    val: r => r.title.toLowerCase(),
    cell: r => titleCell(r),
  },
  { key: "diff", label: "Block", align: "center", sortable: true, val: r => r.meter, cell: r => r.meter },
  {
    key: "psd",
    label: "mPSD",
    align: "center",
    sortable: true,
    title: "Measured population scoring difficulty",
    val: r => r.psd,
    cell: r => psd10(r),
  },
  { key: "tech", label: "Tech", sortable: false, cell: techCell },
  {
    key: "stream",
    label: "Stream",
    align: "right",
    sortable: true,
    title: "measures @bpm",
    val: r => r.se,
    cell: r =>
      r.se
        ? `<span${bdTitle(r)}>${Math.round(r.se)}<span class="dim"> @${r.sb}</span></span>`
        : `<span class="dim">–</span>`,
  },
  {
    key: "rhy",
    label: "Rhythm",
    align: "right",
    sortable: true,
    title: "Rhythm variety",
    val: r => r.rhy,
    cell: r => r.rhy.toFixed(2),
  },
  {
    key: "bpm",
    label: "BPM",
    align: "right",
    sortable: true,
    title: "BPM under most notes",
    val: r => r.bpm,
    cell: bpmCell,
  },
  {
    key: "gain",
    label: "Gain",
    align: "right",
    sortable: true,
    title: "Expected ranking point gain for one more pass",
    val: r => gain(r),
    cell: r => gainCell(gain(r)),
  },
  {
    key: "exgain",
    label: "EX gain",
    align: "right",
    sortable: true,
    title: "Expected best EX gain from one more pass",
    val: r => exGain(r),
    cell: r => {
      const d = exGain(r);
      return d == null ? "" : `<span class="${d >= 0.005 ? "" : "dim"}">+${d.toFixed(2)}</span>`;
    },
  },
  {
    key: "pgain",
    label: "P(gain)",
    align: "right",
    sortable: true,
    title: "Chance that one more pass raises ranking points",
    val: r => r.p_gain,
    cell: r => `${Math.round(r.p_gain * 100)} %`,
  },
  {
    key: "exp",
    label: "EX expected",
    align: "right",
    sortable: true,
    title: "Expected score if you pass",
    val: r => exPred(r),
    cell: r => f2(exPred(r)),
  },
  {
    key: "ex",
    label: "EX %",
    align: "right",
    sortable: true,
    val: r => r.ex_now,
    cell: r => (r.played ? f2(r.ex_now) : ""),
  },
  {
    key: "date",
    label: "Date",
    get actions() {
      return `<button type="button" class="th-toggle" id="dateAgo" aria-pressed="${S.dateAgo}" title="Show time since the score">${CLOCK}</button>`;
    },
    sortable: true,
    val: r => r.date?.getTime(),
    cell: r =>
      r.date
        ? `<span title="${S.dateAgo ? itlDate(r.date) : ago(r.date)}">${S.dateAgo ? ago(r.date) : itlDate(r.date)}</span>`
        : "",
  },
  { key: "passes", label: "Passes", align: "right", sortable: true, val: r => r.passes, cell: r => r.passes || "" },
  {
    key: "sp",
    label: "SP",
    pickLabel: "Song Points gain",
    align: "right",
    sortable: true,
    val: r => r.gain_sp,
    cell: r => `<span class="dim">${fmt(r.gain_sp)}</span>`,
  },
  {
    key: "ep",
    label: "EP",
    pickLabel: "EX Points gain",
    align: "right",
    sortable: true,
    val: r => r.gain_ep,
    cell: r => `<span class="dim">${fmt(r.gain_ep)}</span>`,
  },
  {
    key: "pts",
    label: "Points",
    align: "right",
    sortable: true,
    val: r => r.pts_now,
    cell: r => (r.played ? `${r.pts_now} / ${r.points}` : `<span class="dim">– / ${r.points}</span>`),
  },
];
// plain-text column name (the Date label carries a button)
export const colLabel = c => (c.pickLabel && c.label.includes("<") ? c.pickLabel : c.label);
export const DEFAULT_COLS = ["title", "diff", "psd", "stream", "tech", "gain", "exgain", "date", "passes"];
export const DEFAULT_SORT = { key: "gain", dir: "desc" };
S.selectedCols = (() => {
  try {
    const v = JSON.parse(localStorage.getItem("columns"));
    return Array.isArray(v) ? v.filter(k => COLS.some(c => c.key === k)) : DEFAULT_COLS;
  } catch {
    return DEFAULT_COLS;
  }
})();
if (!S.selectedCols.includes("title")) S.selectedCols.push("title");
S.sort = DEFAULT_SORT;
