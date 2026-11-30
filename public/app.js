import { analyse } from "./model.js";
import {
  listenForBookmarklet,
  bridgeFetch,
  parseItlJson,
  parseLeaderboard,
  chartAliases,
} from "./live.js";
import { itlTable } from "./components.js";
import { $, fmt, esc, dateStr, NARROW } from "./util.js";
import { S } from "./state.js";
import { COLS, DEFAULT_SORT, rowClass, rowTip } from "./columns.js";
import {
  buildFilters,
  filterRows,
  sortChanged,
  setMeterDefault,
  reloadFilters,
  colFilterState,
  openColFilter,
} from "./filters.js";
import { chartList } from "./list.js";
import { stats, profile, placeWho, skillAt } from "./summary.js";
import { busy, status, renderSource, flash } from "./source.js";
import { liveDialog } from "./dialog.js";

// ---------- data ----------
async function loadScores(id) {
  if (S.live.has(id)) return S.live.get(id).scores;
  const r = await fetch(`data/p/${id}.json`);
  if (!r.ok) return [];
  const p = await r.json(),
    d0 = Date.parse(p.day0);
  return p.scores.map(([i, ex, pts, passes, day, clear, grade]) => ({
    i,
    ex: ex / 10000,
    pts,
    passes,
    date: new Date(d0 + day * 86400000),
    clear,
    grade,
  }));
}

async function select_(id, { push = true } = {}) {
  const e = S.LB.find(x => x.id === id) ?? (S.live.has(id) ? { id, name: S.live.get(id).name ?? `#${id}` } : null);
  if (!e) return;
  S.cur = e;
  $("who").value = e.name;
  if (push) {
    const u = new URL(location.href);
    u.searchParams.set("entrant", id);
    if (u.hash.startsWith("#live")) u.hash = "";
    history.replaceState(history.state, "", u);
  }
  try {
    localStorage.setItem("entrant", String(id));
  } catch {}
  if (!S.live.has(id) && bridgeOpen() && !S.bridgeDown) {
    busy(`Fetching ${esc(e.name)} from the ITL tab…`);
    try {
      await fetchViaBridge(id);
      if (S.cur?.id !== id) return;
    } catch (err) {
      S.bridgeDown = true;
      flash(`couldn't fetch (${err.message})`);
    }
  }
  busy(`Computing ${esc(e.name)}…`);
  const scores = await loadScores(id);
  await new Promise(r => setTimeout(r, 0));
  const L = S.live.get(id),
    lbSelf = S.LB.find(x => x.id === id);
  const self = L?.points ?? (lbSelf && (!L || lbSelf.live) ? lbSelf : undefined);
  // chart index -> "unlocked" | "locked"; the entrant response lists only the unlock charts that entrant has unlocked
  let locks = null;
  if (L?.charts?.length) {
    const seen = new Set(chartAliases(S.M, L.charts).values()),
      played = new Set(scores.map(x => x.i));
    locks = new Map();
    S.M.charts.forEach((c, i) => {
      if (c.unlock) locks.set(i, seen.has(i) || played.has(i) ? "unlocked" : "locked");
    });
  }
  S.R = scores.length ? analyse(S.M, scores, { leaderboard: S.LB, selfId: id, self }) : null;
  if (S.R) S.R.locks = locks;
  document.title = `${e.name} – ITL Gains`;
  renderSource();
  if (L?.kind === "entrant" && L.via !== "paste" && !S.bridgeDown && bridgeOpen() && Date.now() - L.fetched > STALE_MS)
    refreshLive({ auto: true });
  if (!S.R) {
    placeWho(false);
    placeInfo(true);
    $("result").hidden = true;
    $("empty").hidden = false;
    $("empty").textContent = `${e.name} has no singles scores in the ${L ? "loaded" : "snapshot"} data, so there is nothing to fit.`;
    return;
  }
  $("empty").hidden = true;
  $("result").hidden = false;
  placeInfo(false);
  const passed = S.R.rows.filter(r => r.played).map(r => r.meter);
  setMeterDefault(passed.length ? Math.max(...passed) : null);
  profile(e, L);
  skillAt(table);
  table();
}

const STALE_MS = 10 * 60 * 1000;
const bridgeOpen = () => !!S.bridge && !!window.opener && !window.opener.closed;
async function fetchViaBridge(id, opts) {
  const r = await bridgeFetch(id, opts);
  recordLive(
    parseItlJson(S.M, r.entrant, { aliases: chartAliases(S.M, [...(S.bridge.allCharts ?? []), ...(r.charts ?? [])]) }),
    { fetched: new Date(r.fetched), leaderboard: r.leaderboard, charts: r.charts, version: r.v, via: "bridge" },
  );
}
let refreshing = false;
async function refreshLive({ auto = false } = {}) {
  if (!S.cur || refreshing) return;
  const id = S.cur.id;
  refreshing = true;
  busy(`Refreshing ${esc(S.cur.name)}…`);
  try {
    await fetchViaBridge(id, { lb: true });
    S.bridgeDown = false;
    if (S.cur?.id === id) await select_(id, { push: false });
  } catch (err) {
    S.bridgeDown = true;
    auto ? renderSource() : flash(`couldn't refresh (${err.message})`);
  } finally {
    refreshing = false;
  }
}

NARROW.addEventListener("change", () => {
  if (!S.R) return;
  table();
});
function table() {
  const { rows, pool } = filterRows(S.R.rows);
  stats(S.R.plan(pool, S.scen, Infinity));
  const col = COLS.find(c => c.key === S.sort.key) ?? COLS.find(c => c.key === "gain"),
    d = S.sort.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    const x = col.val(a),
      y = col.val(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (x > y ? 1 : x < y ? -1 : 0) * d;
  });
  sortChanged();
  if (NARROW.matches) {
    chartList($("allTbl"), rows, { empty: "No charts match the filters." });
    return;
  }
  itlTable($("allTbl"), {
    columns: COLS,
    rows,
    sort: S.sort,
    rowClass,
    rowTip,
    empty: "No charts match the filters.",
    filterState: colFilterState,
    onFilter: openColFilter,
    onSort: s => {
      S.sort = s ?? DEFAULT_SORT;
      table();
    },
    visible: S.selectedCols,
  });
  $("dateAgo")?.addEventListener("click", ev => {
    ev.stopPropagation();
    S.dateAgo = !S.dateAgo;
    try {
      localStorage.setItem("dateAgo", S.dateAgo ? "1" : "0");
    } catch {}
    table();
    $("dateAgo")?.focus();
  });
  $("dateAgo")?.addEventListener("keydown", ev => ev.stopPropagation());
}

// MathJax only for the Information panel, loaded the first time it is shown
let mathLoaded = false;
function loadMath() {
  if (mathLoaded) return;
  mathLoaded = true;
  window.MathJax = { options: { ignoreHtmlClass: "tex2jax_ignore", processHtmlClass: "tex2jax_process" } };
  document.head.append(Object.assign(document.createElement("script"), { src: "https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-chtml.js", async: true }));
}

// without an entrant to show, the Information panel stands on its own below the message
function placeInfo(standalone) {
  const el = $("info");
  if (standalone) {
    $("empty").after(el);
    el.hidden = false;
    loadMath();
  } else if (el.parentElement !== $("result")) {
    $("result").append(el);
    el.hidden = $("tabInfo").getAttribute("aria-selected") !== "true";
    if (!el.hidden) loadMath();
  }
}
function tabs() {
  const btns = [...document.querySelectorAll(".tabs [role=tab]")];
  const show = (name, push = true) => {
    btns.forEach(b => {
      const on = b.dataset.tab === name;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      $(b.dataset.tab).hidden = !on;
    });
    if (name === "info") loadMath();
    if (push) {
      const u = new URL(location.href);
      name === "charts" ? u.searchParams.delete("tab") : u.searchParams.set("tab", name);
      history.replaceState(history.state, "", u);
    }
  };
  btns.forEach((b, k) => {
    b.onclick = () => show(b.dataset.tab);
    b.onkeydown = ev => {
      if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
      const n = btns[(k + (ev.key === "ArrowRight" ? 1 : btns.length - 1)) % btns.length];
      n.focus();
      show(n.dataset.tab);
    };
  });
  const fromUrl = () => {
    const want = new URLSearchParams(location.search).get("tab");
    show(btns.some(b => b.dataset.tab === want) ? want : "charts", false);
  };
  fromUrl();
  addEventListener("popstate", async ev => {
    const id = +new URLSearchParams(location.search).get("entrant");
    if (id && id !== S.cur?.id) await select_(id, { push: false });
    if (ev.state?.sort) S.sort = ev.state.sort;
    fromUrl();
    reloadFilters();
  });
}

function picker() {
  const input = $("who"),
    list = $("whoList");
  let items = [],
    active = -1;
  const show = () => {
    const s = input.value.trim().toLowerCase();
    const pool = S.LB.filter(e => e.hasScores !== 0 || S.live.has(e.id));
    const starts = [],
      has = [];
    for (const e of pool) {
      const n = e.name.toLowerCase();
      if (!s || n.startsWith(s)) starts.push(e);
      else if (n.includes(s)) has.push(e);
      if (starts.length >= 30) break;
    }
    items = [...starts, ...has].slice(0, 30);
    active = items.length ? 0 : -1;
    list.innerHTML = items.length
      ? items
          .map(
            (e, k) =>
              `<li role="option" id="opt${k}" data-id="${e.id}" aria-selected="${k === active}">${esc(e.name)}<small>#${S.LB.indexOf(e) + 1}, ${fmt(e.rankingPoints)}</small></li>`,
          )
          .join("")
      : `<li class="dim">No entrant matches</li>`;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  };
  const hide = () => {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
  };
  const mark = () =>
    list.querySelectorAll("li[data-id]").forEach((li, k) => {
      li.setAttribute("aria-selected", String(k === active));
      if (k === active) {
        li.scrollIntoView({ block: "nearest" });
        input.setAttribute("aria-activedescendant", li.id);
      }
    });
  input.addEventListener("focus", () => {
    input.select();
    show();
  });
  input.addEventListener("input", show);
  input.addEventListener("keydown", ev => {
    if (ev.key === "ArrowDown") {
      active = Math.min(items.length - 1, active + 1);
      mark();
      ev.preventDefault();
    } else if (ev.key === "ArrowUp") {
      active = Math.max(0, active - 1);
      mark();
      ev.preventDefault();
    } else if (ev.key === "Enter" && items[active]) {
      hide();
      input.blur();
      select_(items[active].id);
    } else if (ev.key === "Escape") {
      hide();
      input.value = S.cur?.name ?? "";
      input.blur();
    }
  });
  list.addEventListener("mousedown", ev => {
    const li = ev.target.closest("li[data-id]");
    if (li) {
      ev.preventDefault();
      hide();
      input.blur();
      select_(+li.dataset.id);
    }
  });
  input.addEventListener("blur", () =>
    setTimeout(() => {
      hide();
      if (S.cur) input.value = S.cur.name;
    }, 100),
  );
}

// ITL chart ids (for /chart/<id> links) for charts model.json has none for, kept across visits
function learnChartIds(charts) {
  const alias = chartAliases(S.M, charts);
  const ids = Object.fromEntries(
    charts.filter(c => c.id != null && alias.has(c.hash)).map(c => [S.M.charts[alias.get(c.hash)].hash, c.id]),
  );
  applyChartIds(ids);
  try {
    localStorage.setItem(
      "chartIds",
      JSON.stringify({ ...JSON.parse(localStorage.getItem("chartIds") || "{}"), ...ids }),
    );
  } catch {}
}
function applyChartIds(ids) {
  for (const c of S.M.charts) if (c.chartId == null && ids[c.hash] != null) c.chartId = ids[c.hash];
}

// pasted or uploaded ITL JSON (entrant page, Export Scores, ITL2026.json)
async function useItlJson(json, { fetched = new Date(), via = null } = {}) {
  const d = json?.data?.topScores ? json.data : json,
    charts = Array.isArray(d?.topScores) ? (d.charts ?? []).filter(c => c.hash) : null;
  const prev = S.cur ? { id: S.cur.id, scores: await loadScores(S.cur.id) } : {};
  const parsed = parseItlJson(S.M, json, { ...prev, aliases: charts ? chartAliases(S.M, charts) : [] });
  if (!parsed.scores.length) throw new Error("no singles scores on known charts in it");
  // pasted or uploaded data ends bookmarklet mode
  S.bridge = null;
  S.bridgeDown = false;
  await applyLive(parsed, { fetched, charts, via });
  return `${parsed.scores.length} scores for ${S.cur.name}${parsed.unmatched ? ` (${parsed.unmatched} on unknown charts ignored)` : ""}.`;
}

// S.live leaderboard rows lack the snapshot's profile fields
const withSnap = list =>
  list.map(e => {
    const s0 = S.snapLB.find(x => x.id === e.id);
    return { img: s0?.img, region: s0?.region, title: s0?.title, ...e, hasScores: s0?.hasScores ?? 1 };
  });
function applyLive(parsed, opts = {}) {
  return select_(recordLive(parsed, opts));
}
function recordLive(
  parsed,
  {
    fetched = new Date(),
    leaderboard = null,
    charts = null,
    allCharts = null,
    version = null,
    via = null,
  } = {},
) {
  if (charts || allCharts) learnChartIds([...(allCharts ?? []), ...(charts ?? [])]);
  const id = parsed.entrantId ?? S.cur?.id;
  if (id == null) throw new Error("choose an entrant first");
  if (leaderboard) {
    S.liveLB = parseLeaderboard(leaderboard);
    S.LB = withSnap(S.liveLB);
  }
  if (parsed.points) patchLB(id, parsed.points);
  S.live.set(id, {
    scores: parsed.scores,
    fetched,
    kind: parsed.kind,
    unmatched: parsed.unmatched,
    name: parsed.name ?? S.LB.find(e => e.id === id)?.name,
    img: parsed.img,
    region: parsed.region,
    title: parsed.title,
    points: parsed.points,
    charts,
    version,
    via,
  });
  saveSession();
  return id;
}

// an entrant response is newer than the leaderboard fetched at bookmarklet time
function patchLB(id, points) {
  S.LB = S.LB.map(e => (e.id === id ? { ...e, ...points } : e)).sort((a, b) => b.rankingPoints - a.rankingPoints);
}

// S.live data survives back/forward and reloads within the tab
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
function saveSession() {
  try {
    sessionStorage.setItem(
      "live",
      JSON.stringify({ entrants: [...S.live], liveLB: S.liveLB, bridge: S.bridge, bmVersion: S.bmVersion }),
    );
  } catch {}
}
function restoreSession() {
  try {
    const v = JSON.parse(sessionStorage.getItem("live"), (k, x) =>
      typeof x === "string" && ISO.test(x) ? new Date(x) : x,
    );
    if (!v) return;
    v.entrants.forEach(([id, rec]) => S.live.set(id, rec));
    if (v.liveLB) {
      S.liveLB = v.liveLB;
      S.LB = withSnap(S.liveLB);
    }
    S.live.forEach((rec, id) => rec.points && patchLB(id, rec.points));
    S.bridge = v.bridge;
    S.bmVersion = v.bmVersion ?? null;
  } catch {}
}

// theme follows the system setting
function theme() {
  const mq = matchMedia("(prefers-color-scheme: dark)"),
    sync = () => document.documentElement.classList.toggle("dark", mq.matches);
  sync();
  mq.addEventListener("change", sync);
}

async function main() {
  theme();
  busy("Loading model…");
  S.M = await (await fetch("data/model.json")).json();
  S.snapLB = S.M.leaderboard.map(r => Object.fromEntries(S.M.lb_cols.map((k, j) => [k, r[j]])));
  S.LB = S.snapLB;
  try {
    applyChartIds(JSON.parse(localStorage.getItem("chartIds") || "{}"));
  } catch {}
  restoreSession();
  $("dlgSnapDate").textContent = dateStr(new Date(S.M.snapshot));
  picker();
  buildFilters(() => {
    if (S.R) table();
  });
  tabs();
  $("liveBtn").onclick = liveDialog(json => useItlJson(json, { via: "paste" }));
  $("refreshBtn").onclick = () => refreshLive();
  $("file").onchange = async ev => {
    const f = ev.target.files[0];
    if (!f) return;
    try {
      $("fileMsg").textContent = await useItlJson(JSON.parse(await f.text()), { fetched: new Date(f.lastModified) });
      $("liveDlg").close();
    } catch (e) {
      $("fileMsg").textContent = `Could not use this file: ${e.message}.`;
    }
    ev.target.value = "";
  };
  listenForBookmarklet(msg => {
    if (msg.v >= 5) S.bridge = { self: msg.self, allCharts: msg.allCharts };
    S.bridgeDown = false;
    S.bmVersion = Math.max(S.bmVersion ?? 0, msg.v ?? 1);
    try {
      const parsed = parseItlJson(S.M, msg.entrant, {
        aliases: chartAliases(S.M, [...(msg.allCharts ?? []), ...(msg.charts ?? [])]),
      });
      // the ITL tab re-sends its first message after a reload or back/forward; never let it replace newer data
      if (S.live.get(parsed.entrantId)?.fetched?.getTime() >= Date.parse(msg.fetched)) {
        saveSession();
        return;
      }
      applyLive(parsed, {
        fetched: new Date(msg.fetched),
        leaderboard: msg.leaderboard,
        charts: msg.charts,
        allCharts: msg.allCharts,
        version: msg.v,
      });
    } catch (e) {
      status("error");
      $("source").textContent = `Live data could not be used: ${e.message}`;
    }
  });
  const want =
    +new URLSearchParams(location.search).get("entrant") ||
    (() => {
      try {
        return +localStorage.getItem("entrant");
      } catch {
        return 0;
      }
    })();
  if (want && S.LB.some(e => e.id === want)) await select_(want, { push: false });
  else {
    status("");
    placeInfo(true);
    $("source").innerHTML = `<b>Snapshot</b> <span class="src-sub">${dateStr(new Date(S.M.snapshot))}</span>`;
    $("who").focus();
  }
}
main().catch(e => {
  status("error");
  $("source").textContent = `Failed to load: ${e.message}`;
  console.error(e);
});
