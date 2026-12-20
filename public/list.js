import { esc, fmt, ITL, ago, pad } from "./util.js";
import { S } from "./state.js";
import { COLS, rowClass, rowTip, titleCell, colLabel, psd10, techLine } from "./columns.js";

// phone layout of the Charts table: block, points + title and one value, a terse line of the other selected columns; tap for them with labels
const u = (v, unit) => `${v}<span class="cl-u">${unit}</span>`;
const BRIEF = {
  tech: r => techLine(r),
  stream: r => (r.se ? u(`${Math.round(r.se)}@${r.sb}`, "str") : ""),
  bpm: r => u(COLS.find(x => x.key === "bpm").cell(r), "bpm"),
  rhy: r => u(r.rhy.toFixed(1), "rhy"),
  exp: r =>
    u(
      COLS.find(x => x.key === "exp")
        .val(r)
        .toFixed(2),
      "exp",
    ),
  date: r => (!r.date ? "" : S.dateAgo ? ago(r.date) : `${pad(r.date.getMonth() + 1)}-${pad(r.date.getDate())}`),
  passes: r => (r.passes ? `${r.passes}×` : ""),
  sp: r => u(`+${fmt(r.gain_sp)}`, "SP"),
  ep: r => u(`+${fmt(r.gain_ep)}`, "EP"),
};
const open = new Set();
const CHEV = '<svg class="cl-chev" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// the value column follows the sort, except for sorts the row already shows (title, block)
function sideCol() {
  const c = COLS.find(x => x.key === S.sort.key);
  return c && c.key !== "title" && c.key !== "diff" ? c : COLS.find(x => x.key === "gain");
}

export function chartList(el, rows, { empty }) {
  const side = sideCol();
  const shown = k => S.selectedCols.includes(k) && k !== side.key;
  // mPSD sits under the block chip and EX gain under the side value, so line 2 leaves them out
  const psd = shown("psd"),
    exg = shown("exgain"),
    exgCol = COLS.find(c => c.key === "exgain");
  const under = r => (!r.played && side.key === "exp" ? "" : exgCol.cell(r));
  const rest = COLS.filter(c => !c.hidden && shown(c.key) && !["title", "diff"].includes(c.key));
  // tech goes last: it is the longest and spans the whole width when expanded
  const brief = [...rest.filter(c => c.key !== "tech"), ...rest.filter(c => c.key === "tech")];
  const line = r =>
    brief
      .filter(c => c.key !== "psd" && c.key !== "exgain" && !(c.key === "exp" && exg && !r.played))
      .map(c => [c, (BRIEF[c.key] ?? c.cell)(r)])
      .filter(([, x]) => x)
      .map(([c, x]) => `<span${c.key === "tech" ? ' class="cl-tech"' : ""}>${x}</span>`)
      .join("");
  const item = r => {
    const dd = c =>
      `<div${c.key === "tech" ? ' class="full"' : ""}><dt>${colLabel(c)}</dt><dd>${c.cell(r) || "–"}</dd></div>`;
    const link = r.chartId
      ? `<div><dt>Chart</dt><dd><a class="itl-link" href="${ITL}/chart/${r.chartId}" target="_blank" rel="noopener">Open on ITL</a></dd></div>`
      : "";
    const tech = brief.at(-1)?.key === "tech" ? brief.at(-1) : null;
    const tip = rowTip(r);
    return `<details class="${rowClass(r)}" data-i="${r.i}"${open.has(r.i) ? " open" : ""}><summary${tip ? ` title="${esc(tip)}"` : ""}><span class="cl-left"><span class="cl-blk">${r.meter}</span>${psd ? `<span class="cl-psd">${psd10(r)}</span>` : ""}</span><span class="cl-title">${titleCell(r, { link: false, pts: true })}</span><span class="cl-side"><span>${side.cell(r)}</span>${exg ? `<span class="cl-exg">${under(r)}</span>` : ""}</span>${CHEV}<span class="cl-line">${line(r)}</span></summary><dl>${brief
      .filter(c => c !== tech)
      .map(dd)
      .join("")}${link}${tech ? dd(tech) : ""}</dl></details>`;
  };
  el.innerHTML = `<div class="ItlTable chart-list">${rows.length ? rows.map(item).join("") : `<p class="cl-empty">${esc(empty)}</p>`}</div>`;
  el.querySelectorAll("details").forEach(d =>
    d.addEventListener("toggle", () => {
      const i = +d.dataset.i;
      d.open ? open.add(i) : open.delete(i);
    }),
  );
}
