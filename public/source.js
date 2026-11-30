import { $, esc, dateStr, ago } from "./util.js";
import { S } from "./state.js";
import { BOOKMARKLET_VERSION } from "./live.js";

let busyT = 0;
export const busy = html => {
  clearTimeout(busyT);
  busyT = setTimeout(() => {
    $("source").innerHTML = `<span class="spin"></span>${html}`;
  }, 250);
};
export const status = kind => {
  clearTimeout(busyT);
  $("sourceBar").className = "source-bar " + kind;
  $("sourceBar").title = "";
};

const FLASH_MS = 6000;
export function flash(msg) {
  S.flash = { msg, until: Date.now() + FLASH_MS };
  renderSource();
  setTimeout(renderSource, FLASH_MS + 50);
}

// one line in the top bar: the source and, when something needs action, a short warning; the details go in the tooltip
export function renderSource() {
  const L = S.cur && S.live.get(S.cur.id),
    snap = dateStr(new Date(S.M.snapshot));
  const outdated = L?.kind === "entrant" && L.via !== "paste" && (S.bmVersion ?? L.version ?? 1) < BOOKMARKLET_VERSION;
  const details = [];
  if (L) {
    details.push(
      `Source: ${L.via === "bridge" ? "ITL tab" : L.via === "paste" ? "pasted from ITL" : L.kind === "entrant" ? "ITL site" : "export file"}`,
      `Fetched: ${L.fetched ? L.fetched.toLocaleString() : "–"}`,
      `Scores: ${L.scores.length}`,
    );
    if (L.unmatched) details.push(`Ignored: ${L.unmatched}`);
    if (S.R?.locks) {
      const nUnl = S.M.charts.filter(c => c.unlock).length,
        nLocked = S.R.rows.filter(r => r.unlock && S.R.locks.get(r.i) === "locked").length;
      details.push(`Unlocks: ${nUnl - nLocked} / ${nUnl} unlocked`);
    } else details.push("Unlocks: not in this data");
    details.push(`Leaderboard: ${S.liveLB ? "live" : snap}`);
  } else details.push(`Snapshot: ${snap}`);
  if (S.R?.summary.latest) details.push(`Latest score: ${dateStr(S.R.summary.latest)}`);
  const warn = outdated
    ? 'bookmarklet outdated, get the new one from "Fetch recent scores"'
    : S.flash && Date.now() < S.flash.until
      ? S.flash.msg
      : "";
  if (warn) details.push(warn);
  status(warn ? "warning" : L ? "live" : "");
  $("sourceBar").title = details.join("\n");
  $("refreshBtn").hidden = !(S.cur && S.bridge);
  $("source").innerHTML = `<b>${L ? "Live data" : "Snapshot"}</b> <span class="src-sub">${L ? (L.fetched ? ago(L.fetched) : "") : snap}</span>${warn ? ` <span class="src-warn">${esc(warn)}</span>` : ""}`;
}
