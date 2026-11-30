import { $, fmt, esc } from "./util.js";
import { S } from "./state.js";
import { select } from "./components.js";

export function stats(steps) {
  const s = S.R.summary,
    last = steps[steps.length - 1];
  const topPct = rank => {
    const t = (rank / s.n_entrants) * 100;
    return `${t < 1 ? t.toFixed(1) : Math.ceil(t)} %`;
  };
  const sub = parts => `<div class="sub">${parts.map(x => `<span>${x}</span>`).join("")}</div>`;
  const row = parts => `<div class="row">${parts.map(x => `<span>${x}</span>`).join("")}</div>`;
  const proj = (parts, more) =>
    last
      ? `<div class="proj" title="If every chart lands its expected score">${row(parts)}${more ? row(more) : ""}</div>`
      : "";
  const items = [
    [
      "Rank",
      `#${s.rank}`,
      sub([`of ${fmt(s.n_entrants)}`, `top ${topPct(s.rank)}`]),
      proj([`<b>#${last?.rank}</b>`, `top ${last && topPct(last.rank)}`]),
    ],
    [
      "Ranking points",
      fmt(s.ranking_points),
      sub([`${fmt(s.song_points)} SP`, `${fmt(s.ex_points)} EP`]),
      proj(
        [`<b>${fmt(s.ranking_points + last?.cum)}</b>`],
        [`${fmt(s.song_points + last?.cumSp)} SP`, `${fmt(s.ex_points + last?.cum - last?.cumSp)} EP`],
      ),
    ],
    ["Score floor", fmt(s.cutoff75), "", proj([`<b>${fmt(last?.floor)}</b>`])],
  ];
  $("stats").innerHTML = items
    .map(
      ([l, v, sb, pr]) =>
        `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div>${sb}${pr}</div>`,
    )
    .join("");
  $("planStat").innerHTML = `<div class="label">Potential</div><div class="value">${last ? `+${fmt(last.cum)}` : "–"}</div>${last ? sub([`${steps.length} charts`]) + sub([`+${fmt(last.cumSp)} SP`, `+${fmt(last.cum - last.cumSp)} EP`]) : ""}`;
}

// the entrant search sits in the summary card while an entrant is shown, otherwise in the top bar
export function placeWho(inCard) {
  const box = $("whoBox");
  if (inCard) $("whoSlot").append(box);
  else $("sourceBar").before(box);
  $("who").classList.toggle("who-inline", inCard);
}
export function profile(e, L) {
  const lb = S.LB.find(x => x.id === e.id),
    img = L?.img || lb?.img,
    av = $("avatar");
  const initials = () => {
    av.replaceChildren();
    av.textContent = [...(e.name ?? "?")][0].toUpperCase();
    av.classList.add("initials");
  };
  if (img) {
    const im = new Image();
    im.alt = "";
    im.referrerPolicy = "no-referrer";
    im.onerror = initials;
    im.src = img;
    av.classList.remove("initials");
    av.replaceChildren(im);
  } else initials();
  $("whoMeta").innerHTML = [L?.region || lb?.region, L?.title || lb?.title, `${S.R.summary.n_played} scores`]
    .filter(Boolean)
    .map(x => `<span>${esc(x)}</span>`)
    .join("");
  placeWho(true);
}

// trend = fitted skill continued to the latest score date; cons = skill held at the median date of the best scores
export function skillAt(onChange) {
  const month = d => d.toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  const trend = month(new Date((S.R.tNow + S.M.tmean) * 365.25 * 864e5 + Date.parse(S.M.t0))),
    cons = month(S.R.summary.t_cons_date);
  const el = $("skillAt");
  el.replaceChildren();
  el.hidden = trend === cons;
  if (el.hidden) {
    S.scen = "main";
    return;
  }
  const s = select({
    label: "Skill at",
    minWidth: 120,
    value: S.scen,
    options: [
      { label: cons, value: "cons" },
      { label: trend, value: "main" },
    ],
    onChange: v => {
      S.scen = v;
      onChange();
    },
  });
  el.append(s.el);
}
