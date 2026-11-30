// Live ITL data. The API (itl2026.groovestats.com/api/*) needs the site's session cookie and sends no CORS headers,
// so data arrives from a bookmarklet run on the ITL site (postMessage to this window), a pasted API page or an export file.
import { ITL } from "./util.js";

export const BOOKMARKLET_VERSION = 6; // bump when the message gains fields; older bookmarks are flagged

// Runs in the ITL tab. Opens ITL Gains first (keeps the click's popup permission), fetches the entrant (own, or the one whose
// /entrant/<id> page is open), the leaderboard and the chart list, and posts
// {type: "itl-live", ...} whenever ITL Gains says "itl-ready". It then stays as a bridge: {type: "itl-fetch", id, req, lb} from the
// ITL Gains origin is answered with {type: "itl-entrant", req, ...} for that entrant, plus the leaderboard when lb is set.
// Only these fixed GETs with a numeric id.
export function bookmarkletHref(target) {
  const src = `(async()=>{const T=${JSON.stringify(target)},O=new URL(T).origin,BMV=${BOOKMARKLET_VERSION};
if(location.origin!==${JSON.stringify(ITL)}){alert("Open ${ITL} (logged in) and click the bookmark there.");return}
const w=window.open(T+"#live","itl-gains");
try{const g=async u=>{const r=await fetch(u,{credentials:"same-origin"});return r.json()};
const slim=c=>({id:c.id,hash:c.hash,hashOriginal:c.hashOriginal,title:c.title,titleRomaji:c.titleRomaji,difficulty:c.difficulty,meter:c.meter,playstyle:c.playstyle,chartSongDir:c.chartSongDir});
const s=await g("/api/session"),self=s.data&&s.data.entrantId,m=location.pathname.match(/\\/entrant\\/(\\d+)/),id=m?+m[1]:self;
if(!id)throw Error("not logged in");
const one=async id=>{const e=await g("/api/entrant/"+id);
if(!e.success)throw Error(e.message||e.responseCode);
return{entrant:{entrant:e.data.entrant,topScores:e.data.topScores},charts:(e.data.charts||[]).map(slim)}};
const[r,l,cl]=await Promise.all([one(id),g("/api/entrant/leaderboard"),g("/api/chart/list").catch(()=>null)]);
window.__itlMsg={type:"itl-live",v:BMV,self,fetched:new Date().toISOString(),...r,leaderboard:l.success?l.data.leaderboard:null,allCharts:cl&&cl.success&&Array.isArray(cl.data)?cl.data.map(slim):null};
if(typeof window.__itlBridge==="function")removeEventListener("message",window.__itlBridge);
window.__itlBridge=async ev=>{if(ev.origin!==O||!ev.data)return;
if(ev.data==="itl-ready"){if(window.__itlMsg)ev.source.postMessage(window.__itlMsg,O);return}
if(ev.data.type!=="itl-fetch")return;const id=parseInt(ev.data.id,10);let x;
try{const[e,l]=await Promise.all([one(id),ev.data.lb?g("/api/entrant/leaderboard"):null]);x={...e,leaderboard:l&&l.success?l.data.leaderboard:null}}catch(err){x={error:err.message}}
ev.source.postMessage({type:"itl-entrant",v:BMV,req:ev.data.req,id,fetched:new Date().toISOString(),...x},O)};
addEventListener("message",window.__itlBridge);
w&&w.postMessage(window.__itlMsg,O)}
catch(err){alert("ITL Gains: "+err.message);w&&w.close()}})()`;
  return "javascript:" + encodeURIComponent(src.replace(/\n/g, ""));
}

// ITL Gains side: ask the ITL tab that opened this window for one entrant; resolves with the bridge's reply or rejects
let reqN = 0;
export function bridgeFetch(id, { lb = false, timeoutMs = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!window.opener || window.opener.closed) return reject(new Error("ITL tab closed"));
    const req = ++reqN;
    const done = ev => {
      if (ev.origin === ITL && ev.data?.type === "itl-entrant" && ev.data.req === req) {
        cleanup();
        ev.data.error ? reject(new Error(ev.data.error)) : resolve(ev.data);
      }
    };
    const cleanup = () => {
      removeEventListener("message", done);
      clearTimeout(t);
    };
    const t = setTimeout(() => {
      cleanup();
      reject(new Error("ITL tab did not answer"));
    }, timeoutMs);
    addEventListener("message", done);
    try {
      window.opener.postMessage({ type: "itl-fetch", id, req, lb }, ITL);
    } catch (e) {
      cleanup();
      reject(e);
    }
  });
}

// ITL Gains side: announce readiness to the opener until data arrives
export function listenForBookmarklet(onData) {
  addEventListener("message", ev => {
    if (ev.origin !== ITL || ev.data?.type !== "itl-live") return;
    clearInterval(timer);
    onData(ev.data);
  });
  let n = 0;
  const timer = window.opener
    ? setInterval(() => {
        try {
          window.opener.postMessage("itl-ready", ITL);
        } catch {
          /* opener navigated away */
        }
        if (++n > 120) clearInterval(timer);
      }, 500)
    : null;
}

// clear types: 0 no play, 1 pass, 2 FC, 3 FEC, 4 FFC (grade 1 = quad), 5 FBFC (grade 2 = quint); the "Export Scores" file has labels
const CLEAR_LABELS = { Pass: [1, 0], FC: [2, 0], FEC: [3, 0], FFC: [4, 0], Quad: [4, 1], FBFC: [5, 0], Quint: [5, 2] };
const clearOf = (c, g) =>
  typeof c === "string"
    ? { clear: CLEAR_LABELS[c]?.[0] ?? 1, grade: CLEAR_LABELS[c]?.[1] ?? 0 }
    : { clear: c ?? 1, grade: g ?? 0 };
const normTitle = s =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
// live chart hash -> ITL Gains chart index. Hashes change when ITL patches a chart (hashOriginal keeps the old one),
// so fall back to the original hash, the song folder, then singles title + level + difficulty
export function chartAliases(model, charts = []) {
  const byHash = new Map(model.charts.map((c, i) => [c.hash, i]));
  const bySong = new Map(model.charts.map((c, i) => [`${c.song}|${c.meter}`, i]));
  const byTitle = new Map();
  model.charts.forEach((c, i) => {
    const k = `${normTitle(c.title)}|${c.meter}|${c.diff}`;
    byTitle.set(k, byTitle.has(k) ? -1 : i);
  });
  const out = new Map();
  for (const c of charts) {
    if (!c.hash || (c.playstyle && c.playstyle !== 1)) continue;
    let i =
      byHash.get(c.hash) ??
      (c.hashOriginal ? byHash.get(c.hashOriginal) : undefined) ??
      (c.chartSongDir ? bySong.get(`${c.chartSongDir}|${c.meter}`) : undefined);
    if (i === undefined) {
      for (const t of [c.title, c.titleRomaji]) {
        const j = byTitle.get(`${normTitle(t)}|${c.meter}|${c.difficulty}`);
        if (j >= 0) {
          i = j;
          break;
        }
      }
    }
    if (i !== undefined) out.set(c.hash, i);
  }
  return out;
}

const asDate = v => {
  const d = new Date(v);
  return isNaN(d) ? null : d;
};

// Normalises the accepted file / message shapes to {entrantId, name, scores:[{i, ex, pts, passes, date}], kind, unmatched}
export function parseItlJson(model, json, fallback = {}) {
  const byHash = new Map([...model.charts.map((c, i) => [c.hash, i]), ...(fallback.aliases ?? [])]);
  const bySong = new Map(model.charts.map((c, i) => [`${c.song}|${c.meter}`, i]));
  const byId = new Map(model.charts.filter(c => c.chartId != null).map((c, i) => [c.chartId, model.charts.indexOf(c)]));
  const prevPasses = new Map((fallback.scores ?? []).map(s => [s.i, s.passes]));
  const out = [];
  let unmatched = 0;
  const d = json?.data && (json.data.topScores || json.data.charts) ? json.data : json;

  if (Array.isArray(d?.topScores)) {
    // /api/entrant/<id> response or the bookmarklet's message
    for (const s of d.topScores) {
      const i = byHash.get(s.chartHash);
      if (i === undefined) {
        unmatched++;
        continue;
      }
      out.push({
        i,
        ex: s.ex / 10000,
        pts: s.points,
        passes: Math.max(1, s.totalPasses ?? 1),
        date: asDate(s.lastImproved) ?? new Date(),
        clear: s.clearType ?? 1,
        grade: s.grade ?? 0,
      });
    }
    return {
      kind: "entrant",
      entrantId: d.entrant?.id ?? fallback.id,
      name: d.entrant?.name,
      img: d.entrant?.profileImg,
      region: d.entrant?.regionName,
      title: d.entrant?.title,
      points: d.entrant?.rankingPoints == null ? null : {
        rankingPoints: d.entrant.rankingPoints,
        songPoints: d.entrant.songPoints,
        exPoints: d.entrant.exPoints,
      },
      scores: out,
      unmatched,
    };
  }
  if (Array.isArray(d?.charts)) {
    // "Export Scores" (ITL Online 2026 - Export.json): charts without hashes, each with topScore and all scores
    for (const c of d.charts) {
      if (!c.topScore || (c.playstyle && c.playstyle !== 1)) continue;
      const i = byId.get(c.id) ?? bySong.get(`${c.chartSongDir}|${c.meter}`);
      if (i === undefined) {
        unmatched++;
        continue;
      }
      const t = c.topScore;
      out.push({
        i,
        ex: t.ex / 10000,
        pts: t.points,
        passes: Math.max(1, t.totalPasses ?? (c.scores?.length || 1)),
        date: asDate(t.lastImproved) ?? asDate(t.dateAdded) ?? new Date(),
        ...clearOf(t.clearType, t.grade),
      });
    }
    return { kind: "export", entrantId: fallback.id, scores: out, unmatched };
  }
  if (d?.hashMap) {
    // "Export ITL2026.json" (the Simply Love module's file): no pass counts, so keep the snapshot's
    for (const [h, s] of Object.entries(d.hashMap)) {
      const i = byHash.get(h);
      if (i === undefined) {
        unmatched++;
        continue;
      }
      out.push({
        i,
        ex: s.ex / 10000,
        pts: s.points,
        passes: Math.max(1, prevPasses.get(i) ?? 1),
        date: asDate(s.date) ?? new Date(),
        ...clearOf(s.clearType, 0),
      });
    }
    return { kind: "itl2026json", entrantId: fallback.id, scores: out, unmatched };
  }
  throw new Error("not an ITL entrant, export or ITL2026.json file");
}

export function parseLeaderboard(list) {
  return list.map(e => ({
    id: e.id,
    name: e.name,
    rankingPoints: e.rankingPoints,
    songPoints: e.songPoints,
    exPoints: e.exPoints,
    live: true,
  }));
}
