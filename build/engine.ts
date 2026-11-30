// libparity's reading of one chart in the shape of the charts jsonl rows (public analyze() only).
import { analyze, Foot, TECH_ERROR_INFO, TECH_INFO } from "../../libparity/engines/typescript/dist/esm/index.js"
import type { Notedata } from "../../libparity/engines/typescript/dist/esm/index.js"

export interface ReadingRow {
  b: number; s: number
  /** foot per column: "L" | "R" | "." */
  f: string[]
  t: string[]; e: string[]
  /** facing from the body angle: "F" up to 90 degrees, else the side turned to */
  fc: string
  a: number
  /** column of each foot part (left heel, left toe, right heel, right toe), -1 when lifted */
  fp: number[]
}

const LR = (f: Foot) => (f === Foot.LEFT_HEEL || f === Foot.LEFT_TOE ? "L" : f === Foot.NONE ? "." : "R")
const QUARTER = Math.PI / 2 + 1e-6

export function read(notes: Notedata) {
  const an = analyze("dance-single", notes)
  if (!an) throw new Error("engine returned no result")
  const feet = an.feet.map(LR)
  const perRow: string[][] = an.rows.map(() => [".", ".", ".", "."])
  notes.forEach((n, i) => { if (an.noteRows[i] >= 0) perRow[an.noteRows[i]][n.col] = feet[i] })
  const techCounts: Record<string, number> = {}
  an.techCounts.forEach((n, t) => { if (n) techCounts[TECH_INFO[t].code] = n })
  return {
    rows: an.rows.map((r, i): ReadingRow => ({
      b: +r.beat.toFixed(4), s: +r.second.toFixed(4), f: perRow[i],
      t: r.techs.map(t => TECH_INFO[t].code).sort(), e: r.errors.map(e => TECH_ERROR_INFO[e].code).sort(),
      fc: Math.abs(r.angle) > QUARTER ? (r.angle > 0 ? "R" : "L") : "F",
      a: +r.angle.toFixed(4), fp: r.footColumns.slice(1),
    })),
    mineRows: an.mineRows.map(m => ({ b: +m.beat.toFixed(4), s: +m.second.toFixed(4), t: m.techs.map(t => TECH_INFO[t].code) })),
    techCounts,
  }
}
