export const $ = id => document.getElementById(id);
export const fmt = n => (n == null ? "–" : Math.round(n).toLocaleString("en-US"));
export const f2 = n => (n == null ? "–" : n.toFixed(2));
export const esc = s =>
  String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const dateStr = d => (d ? d.toISOString().slice(0, 10) : "–");
export const pad = n => String(n).padStart(2, "0");
export const itlDate = d => {
  if (!d) return "–";
  const h = d.getHours();
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} (${pad(h % 12 || 12)}:${pad(d.getMinutes())} ${h < 12 ? "AM" : "PM"})`;
};
const RTF = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export const ago = d => {
  const s = (d - Date.now()) / 1000,
    a = Math.abs(s);
  if (a < 60) return "just now";
  const [n, u] =
    a < 3600
      ? [s / 60, "minute"]
      : a < 86400
        ? [s / 3600, "hour"]
        : a < 86400 * 45
          ? [s / 86400, "day"]
          : a < 86400 * 365
            ? [s / (86400 * 30.44), "month"]
            : [s / (86400 * 365.25), "year"];
  return RTF.format(Math.round(n), u);
};
export const ITL = "https://itl2026.groovestats.com";
export const NARROW = matchMedia("(max-width: 700px)");
