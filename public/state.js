// shared mutable state of the page
export const S = {
  M: null, // model.json
  snapLB: null, // snapshot leaderboard
  liveLB: null, // leaderboard from the bookmarklet
  LB: null, // the leaderboard in use
  live: new Map(), // entrant id -> {scores, fetched, kind, unmatched, name, img, region, title, charts, version, via}
  cur: null, // current entrant {id, name}
  R: null, // analyse() result for it, plus locks: Map(chart index -> "unlocked" | "locked") or null
  scen: "main", // "main" (skill trend) or "cons" (skill at the median score date)
  bridge: null, // {self, allCharts} once a v5+ bookmarklet message arrives
  bridgeDown: false, // a bridge fetch failed: no automatic fetches until ↻ or the bookmarklet succeeds
  flash: null, // {msg, until}: short message in the top bar
  bmVersion: null, // newest bookmarklet version that sent itl-live
  DEF: null, // range filter definitions {tech, fixed, byId}
  F: null, // filter defaults
  applied: null, // filters in effect
  selectedCols: null,
  sort: null,
  dateAgo: (() => {
    try {
      return localStorage.getItem("dateAgo") !== "0";
    } catch {
      return true;
    }
  })(),
};
