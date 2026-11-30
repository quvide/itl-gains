// One JSON line per dance-single chart with metadata, GrooveStats hash, timing, raw notes and the libparity reading
// (per row: feet, techs, errors, facing, angle, foot columns; mine rows; tech counts).
//   node build/extract.ts <out.jsonl> <shard>/<nshards> <packDir>...   (build/extract.py runs it per season)
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { createHash } from "node:crypto"
import { ENGINE_VERSION } from "../../libparity/engines/typescript/dist/esm/index.js"
import type { Notedata } from "../../libparity/engines/typescript/dist/esm/index.js"
import { read } from "./engine.ts"
import { loadSSC } from "./simfile.ts"

const [outFile, shardSpec, ...packDirs] = process.argv.slice(2)
const [shard, nshards] = (shardSpec ?? "0/1").split("/").map(Number)

function parseMSD(content: string): { key: string; value: string }[] {
  const props: { key: string; value: string }[] = []
  content = content.replace(/\/\/[^\n]*/g, "")
  const re = /#([^:;]+):([^;]*);/g
  let m
  while ((m = re.exec(content)) !== null) props.push({ key: m[1].trim().toUpperCase(), value: m[2] })
  return props
}

// .sm -> minimal .ssc (loadSSC is ssc-only). NOTES fields: type:desc:diff:meter:radar:data
function smToSsc(raw: string): string {
  raw = raw.replace(/\/\/[^\n]*/g, "")
  let out = ""
  const re = /#([^:;]+):([^;]*);/g
  let m
  while ((m = re.exec(raw)) !== null) {
    const key = m[1].trim().toUpperCase()
    if (key !== "NOTES") {
      out += `#${key}:${m[2]};\n`
      continue
    }
    const parts = m[2].split(":")
    if (parts.length < 6) continue
    const [type, desc, diff, meter] = parts
    const data = parts.slice(5).join(":")
    out += `#NOTEDATA:;\n#STEPSTYPE:${type.trim()};\n#DESCRIPTION:${desc.trim()};\n#DIFFICULTY:${normDiff(diff.trim())};\n#METER:${meter.trim()};\n#NOTES:${data};\n`
  }
  return out
}

function normDiff(d: string): string {
  const l = d.toLowerCase()
  if (l === "beginner") return "Beginner"
  if (l === "easy" || l === "basic" || l === "light") return "Easy"
  if (l === "medium" || l === "another" || l === "trick" || l === "standard" || l === "difficult") return "Medium"
  if (l === "hard" || l === "ssr" || l === "maniac" || l === "heavy") return "Hard"
  if (l === "challenge" || l === "smaniac" || l === "expert" || l === "oni") return "Challenge"
  return "Edit"
}

// GrooveStats V3 hash, mirroring Simply Love's SL-ChartParser.lua: SHA1 of the
// minimized note string (whitespace-stripped, measures halved while even rows
// are empty) concatenated with the normalized BPMS string, first 16 hex chars.
function minimizeChart(chart: string): string {
  const out: string[] = []
  let measure: string[] = []
  const flush = () => {
    let minimal = false
    while (!minimal && measure.length % 2 === 0 && measure.length > 0) {
      let allZero = true
      for (let i = 1; i < measure.length; i += 2) {
        if (measure[i] !== "0".repeat(measure[i].length)) { allZero = false; break }
      }
      if (allZero) measure = measure.filter((_, i) => i % 2 === 0)
      else minimal = true
    }
    out.push(...measure)
    measure = []
  }
  for (const line of chart.split("\n")) {
    if (line.length === 0) continue
    if (line === ",") { flush(); out.push(",") } else measure.push(line)
  }
  if (measure.length) flush()
  return out.join("\n")
}
function normalizeFloats(param: string): string {
  return param.split(",").filter(s => s.length).map(pair => {
    const [a, b] = pair.split("=")
    const f = (s: string) => (Math.floor(parseFloat(s.replace(/[\x00-\x1f]/g, "")) * 1000 + 0.5) / 1000).toFixed(3)
    return f(a) + "=" + f(b)
  }).join(",")
}
function gsHash(notes: string, bpms: string): string {
  const body = notes.replace(/\r\n?/g, "\n").replace(/\/\/[^\n]*/g, "").replace(/[\r\t\f\v ]+/g, "")
  // SL strips leading newlines and a single trailing newline from the NOTES body
  const trimmed = body.replace(/^\n+/, "").replace(/\n$/, "")
  const minimized = minimizeChart(trimmed)
  return createHash("sha1").update(minimized + normalizeFloats(bpms.replace(/\s+/g, "")), "utf8").digest("hex").slice(0, 16)
}

interface ChartHeader { stepsType: string; difficulty: string; description: string; meter: string; credit: string; chartName: string; notes: string; bpms: string }

function listCharts(ssc: string): { header: Record<string, string>; charts: ChartHeader[] } {
  const props = parseMSD(ssc)
  const header: Record<string, string> = {}
  const charts: ChartHeader[] = []
  let cur: Record<string, string> | null = null
  for (const { key, value } of props) {
    if (key === "NOTEDATA") { cur = {}; charts.push(cur as any); continue }
    const target = cur ?? header
    if (!(key in target) || target[key].trim() === "") target[key] = value
  }
  return {
    header,
    charts: charts.map((c: any) => ({
      stepsType: (c.STEPSTYPE ?? "").trim(),
      difficulty: (c.DIFFICULTY ?? "").trim(),
      description: (c.DESCRIPTION ?? "").trim(),
      meter: (c.METER ?? "").trim(),
      credit: (c.CREDIT ?? "").trim(),
      chartName: (c.CHARTNAME ?? "").trim(),
      notes: c.NOTES ?? "",
      bpms: (c.BPMS ?? "").trim() ? c.BPMS : header.BPMS ?? "",
    })),
  }
}

const convDir = fs.mkdtempSync(path.join(os.tmpdir(), "extract-"))
const out = fs.openSync(outFile, "w")

let songIdx = 0
for (const packDir of packDirs) {
  const pack = path.basename(packDir)
  const folders = fs.readdirSync(packDir).filter(f => fs.statSync(path.join(packDir, f)).isDirectory()).sort()
  for (const folder of folders) {
    const my = songIdx++ % nshards === shard
    if (!my) continue
    const dir = path.join(packDir, folder)
    const files = fs.readdirSync(dir)
    const ssc = files.find(f => f.toLowerCase().endsWith(".ssc"))
    const sm = files.find(f => f.toLowerCase().endsWith(".sm"))
    if (!ssc && !sm) continue
    let chartPath: string
    let fileType: string
    if (ssc) { chartPath = path.join(dir, ssc); fileType = "ssc" }
    else {
      chartPath = path.join(convDir, folder.replace(/[^\w.-]/g, "_") + ".ssc")
      fs.writeFileSync(chartPath, smToSsc(fs.readFileSync(path.join(dir, sm!), "utf8")))
      fileType = "sm"
    }
    const content = fs.readFileSync(chartPath, "utf8")
    const { header, charts } = listCharts(content)
    const seenDiff = new Set<string>()
    for (const ch of charts) {
      if (ch.stepsType !== "dance-single") continue
      if (seenDiff.has(ch.difficulty)) continue // loadSSC can't address 2nd Edit
      seenDiff.add(ch.difficulty)
      const t0 = Date.now()
      try {
        const chart = loadSSC(chartPath, { difficulty: ch.difficulty })
        if (chart.notes.filter(n => n.type !== "Mine" && !n.fake).length < 8) continue
        const notes = chart.notes.map(n => ({ ...n, parity: undefined }))
        const run = read(notes as Notedata)
        const bpms = (ch.bpms || header.BPMS || "").split(",").map(s => s.trim()).filter(Boolean).map(s => s.split("=").map(Number))
        const rec = {
          pack, song: folder, file: path.basename(ssc ?? sm!), fileType,
          title: (header.TITLE ?? "").trim(), artist: (header.ARTIST ?? "").trim(),
          difficulty: ch.difficulty, meter: parseInt(ch.meter) || 0,
          description: ch.description, credit: ch.credit || (header.CREDIT ?? "").trim(), chartName: ch.chartName,
          hash: gsHash(ch.notes, ch.bpms || header.BPMS || ""),
          bpms, offset: parseFloat(header.OFFSET ?? "0") || 0,
          musicLength: parseFloat(header.MUSICLENGTH ?? "0") || 0,
          notes: notes.map(n => [+n.beat.toFixed(4), +n.second.toFixed(4), n.col, n.type[0], n.hold ? +n.hold.toFixed(4) : 0, n.quant, n.fake ? 1 : 0, n.warped ? 1 : 0]),
          rows: run.rows, mineRows: run.mineRows, engineVersion: ENGINE_VERSION,
          techCounts: run.techCounts,
          engineMs: Date.now() - t0, warnings: chart.warnings,
        }
        fs.writeSync(out, JSON.stringify(rec) + "\n")
      } catch (err) {
        fs.writeSync(out, JSON.stringify({ pack, song: folder, difficulty: ch.difficulty, error: String((err as Error).message).slice(0, 300) }) + "\n")
      }
    }
  }
}
fs.closeSync(out)
