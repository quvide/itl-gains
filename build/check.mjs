// Compares the browser model's theta/delta with the Python fit (data/work/fit_check.json from export.py; run by itl.py data / check) for every entrant
import { readFileSync } from "node:fs";
import { analyse } from "../public/model.js";
const model = JSON.parse(readFileSync(new URL("../public/data/model.json", import.meta.url)));
const fit = JSON.parse(readFileSync(new URL("../data/work/fit_check.json", import.meta.url)));
const load = id => {
  const p = JSON.parse(readFileSync(new URL(`../public/data/p/${id}.json`, import.meta.url)));
  const d0 = Date.parse(p.day0);
  return p.scores.map(([i, ex, pts, passes, day]) => ({
    i,
    ex: ex / 10000,
    pts,
    passes,
    date: new Date(d0 + day * 86400000),
  }));
};
let worst = 0;
const errs = [];
for (const [id, [th, de]] of Object.entries(fit)) {
  const r = analyse(model, load(id), { fitOnly: true });
  const e = Math.max(Math.abs(r.theta - th), Math.abs(r.delta - de));
  worst = Math.max(worst, e);
  errs.push(e);
}
errs.sort((a, b) => a - b);
console.log(
  "theta/delta vs fit over",
  errs.length,
  "entrants: median",
  errs[errs.length >> 1].toExponential(1),
  "p99",
  errs[Math.floor(errs.length * 0.99)].toExponential(1),
  "max",
  worst.toExponential(1),
);
