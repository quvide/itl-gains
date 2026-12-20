// Minimal re-creations of the Ant Design components the ITL 2026 site uses (Slider, Select, Table with sorters),
// plus the filter bar's pills and choice lists.
import { esc } from "./util.js";

const svg = (path, cls) =>
  `<svg class="${cls}" viewBox="64 64 896 896" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="${path}"/></svg>`;
export const closeIcon = () => svg(CLOSE, "");
export const sortCaret = dir => svg(dir === "asc" ? CARET_UP : CARET_DOWN, "sort-caret");
const DOWN = "M884 256h-75c-5.1 0-9.9 2.5-12.9 6.6L512 654.2 227.9 262.6c-3-4.1-7.8-6.6-12.9-6.6h-75c-6.5 0-10.3 7.4-6.5 12.7l352.6 486.1c12.8 17.6 39 17.6 51.7 0l352.6-486.1c3.9-5.3.1-12.7-6.4-12.7z";
const CLOSE = "M563.8 512l262.5-312.9c4.4-5.2.7-13.1-6.1-13.1h-79.8c-4.7 0-9.2 2.1-12.3 5.7L511.6 449.8 295.1 191.7c-3-3.6-7.5-5.7-12.3-5.7H203c-6.8 0-10.5 7.9-6.1 13.1L459.4 512 196.9 824.9A7.95 7.95 0 00203 838h79.8c4.7 0 9.2-2.1 12.3-5.7l216.5-258.1 216.5 258.1c3 3.6 7.5 5.7 12.3 5.7h79.8c6.8 0 10.5-7.9 6.1-13.1L563.8 512z";
const CHECK = "M912 190h-69.9c-9.8 0-19.1 4.5-25.1 12.2L404.7 724.5 207 474a32 32 0 00-25.1-12.2H112c-6.7 0-10.4 7.7-6.3 12.9l273.9 347c12.8 16.2 37.4 16.2 50.3 0l488.4-618.9c4.1-5.1.4-12.8-6.3-12.8z";
const CARET_UP = "M858.9 689L530.5 308.2c-9.4-10.9-28.9-10.9-38.3 0L165.1 689c-12.2 14.2-1.2 35 19.1 35h655.6c20.3 0 31.3-20.8 19.1-35z";
const CARET_DOWN = "M840.4 300H183.6c-19.7 0-30.7 20.8-18.5 35l328.4 380.8c9.4 10.9 27.5 10.9 37 0L858.9 335c12.2-14.2 1.2-35-18.5-35z";

let openPopup = null;
document.addEventListener("mousedown", ev => {
  if (openPopup && !ev.composedPath().includes(openPopup.root)) openPopup.close();
});

// <div> label "Name (lo - hi)" over a two-handle slider; onChange([lo, hi]) while dragging
export function rangeSlider({
  label,
  min,
  max,
  step = 1,
  value = [min, max],
  onChange = () => {},
  format = x => +x.toFixed(6),
}) {
  const root = document.createElement("div");
  root.className = "itl-field";
  root.innerHTML = `<div class="itl-label"></div><div class="ant-slider" role="group"><div class="ant-slider-rail"></div><div class="ant-slider-track"></div>
    <div class="ant-slider-handle" role="slider" tabindex="0" aria-label="${esc(label)} minimum"></div><div class="ant-slider-handle" role="slider" tabindex="0" aria-label="${esc(label)} maximum"></div></div>`;
  const [lab, sl] = root.children,
    track = sl.querySelector(".ant-slider-track"),
    hs = sl.querySelectorAll(".ant-slider-handle");
  let v = [...value];
  const pct = x => (max === min ? 0 : ((x - min) / (max - min)) * 100);
  const snap = x => Math.min(max, Math.max(min, Math.round((x - min) / step) * step + min));
  const draw = () => {
    lab.textContent = `${label} (${format(v[0])} - ${format(v[1])})`;
    hs[0].style.left = pct(v[0]) + "%";
    hs[1].style.left = pct(v[1]) + "%";
    track.style.left = pct(v[0]) + "%";
    track.style.width = pct(v[1]) - pct(v[0]) + "%";
    hs.forEach((h, k) => {
      h.setAttribute("aria-valuemin", min);
      h.setAttribute("aria-valuemax", max);
      h.setAttribute("aria-valuenow", v[k]);
    });
  };
  const set = (k, x) => {
    x = snap(x);
    if (k === 0) v[0] = Math.min(x, v[1]);
    else v[1] = Math.max(x, v[0]);
    draw();
    onChange([...v]);
  };
  const at = ev => {
    const r = sl.getBoundingClientRect();
    return min + ((ev.clientX - r.left) / r.width) * (max - min);
  };
  // a pointer press hides the focus ring until a key press or focus leaves
  sl.addEventListener("focusout", ev => !sl.contains(ev.relatedTarget) && sl.classList.remove("by-pointer"));
  sl.addEventListener("pointerdown", ev => {
    ev.preventDefault();
    sl.classList.add("by-pointer");
    const x = at(ev),
      onTrack = ev.target === track;
    const k = Math.abs(x - v[0]) <= Math.abs(x - v[1]) && !(v[0] === v[1] && x > v[1]) ? 0 : 1;
    const start = [...v],
      x0 = x;
    if (!onTrack) set(k, x);
    hs[onTrack ? 0 : k].focus();
    sl.classList.add("dragging");
    const move = e => {
      if (onTrack) {
        const d = snap(at(e) - x0 + min) - min,
          span = start[1] - start[0],
          lo = Math.min(max - span, Math.max(min, start[0] + d));
        v = [lo, lo + span];
        draw();
        onChange([...v]);
      } else set(k, at(e));
    };
    const up = () => {
      sl.classList.remove("dragging");
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  });
  hs.forEach((h, k) =>
    h.addEventListener("keydown", ev => {
      const d = {
        ArrowLeft: -step,
        ArrowDown: -step,
        ArrowRight: step,
        ArrowUp: step,
        PageDown: -step * 10,
        PageUp: step * 10,
      }[ev.key];
      sl.classList.remove("by-pointer");
      if (ev.key === "Home") set(k, min);
      else if (ev.key === "End") set(k, max);
      else if (d) set(k, v[k] + d);
      else return;
      ev.preventDefault();
    }),
  );
  draw();
  return {
    el: root,
    get: () => [...v],
    set: nv => {
      v = [...nv];
      draw();
    },
  };
}

// antd Select (single). options: [{label, value, disabled}]
export function select({ label, options, value, onChange = () => {}, minWidth = 250, placeholder = "" }) {
  const root = document.createElement("div");
  root.className = "itl-select-wrap";
  root.innerHTML = `${label ? `<div class="itl-label">${esc(label)}</div>` : ""}<div class="ant-select" tabindex="0" role="combobox" aria-haspopup="listbox" aria-expanded="false" style="min-width:${minWidth}px"><div class="ant-select-selector"></div><span class="ant-select-arrow">${svg(DOWN, "")}</span></div>`;
  const box = root.querySelector(".ant-select"),
    sel = box.querySelector(".ant-select-selector");
  let v = value,
    dd = null,
    active = 0;
  const lbl = x => options.find(o => o.value === x)?.label ?? x;
  const draw = () => {
    sel.innerHTML =
      v == null
        ? `<span class="ant-select-selection-placeholder">${esc(placeholder)}</span>`
        : `<span class="ant-select-selection-item">${esc(lbl(v))}</span>`;
    if (dd) drawDd();
  };
  const isOn = x => v === x;
  const drawDd = () => {
    dd.innerHTML = options
      .map(
        (o, k) =>
          `<div class="ant-select-item${isOn(o.value) ? " ant-select-item-option-selected" : ""}${o.disabled ? " ant-select-item-option-disabled" : ""}${k === active ? " ant-select-item-option-active" : ""}" role="option" aria-selected="${isOn(o.value)}" data-k="${k}"><span>${esc(o.label)}</span></div>`,
      )
      .join("");
  };
  const pick = o => {
    if (!o || o.disabled) return;
    v = o.value;
    draw();
    close();
    onChange(v);
  };
  const close = () => {
    if (!dd) return;
    dd.remove();
    dd = null;
    box.classList.remove("ant-select-open");
    box.setAttribute("aria-expanded", "false");
    if (openPopup?.root === root) openPopup = null;
  };
  const open = () => {
    if (dd) return;
    openPopup?.close();
    dd = document.createElement("div");
    dd.className = "ant-select-dropdown";
    dd.setAttribute("role", "listbox");
    active = Math.max(
      0,
      options.findIndex(o => isOn(o.value)),
    );
    box.after(dd);
    drawDd();
    box.classList.add("ant-select-open");
    box.setAttribute("aria-expanded", "true");
    dd.addEventListener("mousedown", ev => {
      ev.preventDefault();
      const it = ev.target.closest("[data-k]");
      if (it) pick(options[+it.dataset.k]);
    });
    openPopup = { root, close };
  };
  box.addEventListener("mousedown", ev => {
    ev.preventDefault();
    box.focus();
    dd ? close() : open();
  });
  box.addEventListener("keydown", ev => {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      if (!dd) open();
      else {
        active = (active + (ev.key === "ArrowDown" ? 1 : options.length - 1)) % options.length;
        drawDd();
      }
      ev.preventDefault();
    } else if (ev.key === "Enter" || ev.key === " ") {
      if (!dd) open();
      else pick(options[active]);
      ev.preventDefault();
    } else if (ev.key === "Escape" || ev.key === "Tab") close();
  });
  box.addEventListener("blur", () =>
    setTimeout(() => {
      if (!root.contains(document.activeElement)) close();
    }, 0),
  );
  draw();
  return {
    el: root,
    get: () => v,
    set: nv => {
      v = nv;
      draw();
    },
  };
}

// bins picked by tapping both ends (a mouse can drag), over a rangeSlider whose stops are the bin edges
// value [a, b] is inclusive bin indices; text(v) is shown after the label; counts(c) sets the charts per bin
// edges (each bin's lower edge) label the lines between bins; capFirst scales the bars by the other bins, cutting off the first
export function cellRange({ label, cells, edges, capFirst = false, value = [0, cells.length - 1], text = () => "", onChange = () => {} }) {
  const n = cells.length,
    root = document.createElement("div");
  root.className = "itl-field cell-field" + (edges ? " edged" : "");
  root.innerHTML = `<div class="itl-label"><span><b>${esc(label)}</b> <span></span></span><span class="cell-hint" aria-live="polite"></span><button type="button" class="ant-btn cell-any">Any</button></div>
    <div class="cell-body"><div class="cells" role="group" aria-label="${esc(label)}">${cells
      .map(
        (c, k) =>
          `<button type="button" class="cell" data-k="${k}" aria-label="${esc(c)}"><span class="cell-label" aria-hidden="true">${esc(edges ? edges[k] : c)}</span></button>`,
      )
      .join("")}</div></div>`;
  const [lab, body] = root.children,
    box = body.firstChild,
    [head, hint, any] = lab.children,
    txt = head.lastChild,
    bs = [...box.children],
    slider = rangeSlider({
      label,
      min: 0,
      max: n,
      value: [value[0], value[1] + 1],
      onChange: ([lo, hi]) => {
        const a = Math.min(lo, n - 1),
          nv = [a, Math.max(a, hi - 1)];
        anchor = null;
        if (nv[0] !== v[0] || nv[1] !== v[1]) emit(nv);
      },
    });
  body.append(slider.el);
  let v = [...value],
    anchor = null,
    counts = null,
    drag = null;
  const draw = () => {
    const all = v[0] === 0 && v[1] === n - 1,
      sv = slider.get();
    if (sv[0] !== v[0] || sv[1] !== v[1] + 1) slider.set([v[0], v[1] + 1]);
    txt.textContent = text(v);
    hint.textContent = anchor == null ? "" : "tap the other end";
    any.hidden = all;
    const m = Math.max(1, ...(counts ?? []).slice(capFirst ? 1 : 0));
    bs.forEach((b, k) => {
      const on = !all && k >= v[0] && k <= v[1];
      b.classList.toggle("in", on);
      b.classList.toggle("lo", on && k === v[0]);
      b.classList.toggle("hi", on && k === v[1]);
      b.classList.toggle("anchor", k === anchor);
      b.setAttribute("aria-pressed", on);
      if (counts) {
        b.title = `${cells[k]}: ${counts[k]} charts`;
        b.classList.toggle("empty", !counts[k]);
        b.style.setProperty("--fill", Math.min(1, Math.sqrt(counts[k] / m)));
        b.classList.toggle("capped", counts[k] > m);
      }
    });
  };
  const emit = nv => {
    v = nv;
    draw();
    onChange([...v]);
  };
  const tap = k => {
    if (anchor == null) {
      anchor = k;
      emit([k, k]);
    } else {
      const a = anchor;
      anchor = null;
      emit([Math.min(a, k), Math.max(a, k)]);
    }
  };
  box.addEventListener("click", ev => {
    const b = ev.target.closest(".cell");
    if (!b) return;
    if (drag?.moved) return void (drag = null);
    drag = null;
    tap(+b.dataset.k);
  });
  box.addEventListener("pointerdown", ev => {
    const b = ev.target.closest(".cell");
    if (!b || ev.pointerType !== "mouse" || ev.button) return;
    drag = { k: +b.dataset.k, moved: false };
    const move = e => {
      const c = document.elementFromPoint(e.clientX, e.clientY)?.closest(".cell");
      if (!c || !box.contains(c) || (!drag.moved && +c.dataset.k === drag.k)) return;
      const k = +c.dataset.k,
        nv = [Math.min(drag.k, k), Math.max(drag.k, k)];
      drag.moved = true;
      anchor = null;
      if (nv[0] !== v[0] || nv[1] !== v[1]) emit(nv);
    };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  });
  any.onclick = () => {
    anchor = null;
    emit([0, n - 1]);
  };
  draw();
  return {
    el: root,
    get: () => [...v],
    set: nv => {
      v = [...nv];
      anchor = null;
      draw();
    },
    counts: c => {
      counts = c;
      draw();
    },
  };
}

// cellRange over the bins between ticks; ticks end with Infinity; value and text use tick indices [lo, hi], i.e. bins lo..hi-1
export function histSlider({ label, ticks, capFirst, value = [0, ticks.length - 1], text = () => "", onChange = () => {} }) {
  const n = ticks.length - 1;
  const cr = cellRange({
    label,
    cells: ticks.slice(0, n).map((t, k) => (k === n - 1 ? `${t}+` : `${t}–${ticks[k + 1]}`)),
    edges: ticks.slice(0, n).map(String),
    capFirst,
    value: [value[0], Math.max(value[0], value[1] - 1)],
    text: ([a, b]) => text([a, b + 1]),
    onChange: ([a, b]) => onChange([a, b + 1]),
  });
  const get = () => {
    const [a, b] = cr.get();
    return [a, b + 1];
  };
  return { el: cr.el, get, set: ([lo, hi]) => cr.set([lo, Math.max(lo, hi - 1)]), counts: cr.counts };
}

// pill button with a popover: label(html) and active state are set by the owner; content is a node shown when open
export function pill({ content, onRemove, removeLabel = "Remove", className = "" }) {
  const root = document.createElement("div");
  root.className = "pill " + className;
  root.innerHTML = `<button type="button" class="pill-main" aria-haspopup="dialog" aria-expanded="false"></button>${onRemove ? `<button type="button" class="pill-x" aria-label="${esc(removeLabel)}">${svg(CLOSE, "")}</button>` : ""}`;
  const main = root.querySelector(".pill-main"),
    pop = document.createElement("div");
  pop.className = "pill-pop";
  pop.setAttribute("role", "dialog");
  pop.hidden = true;
  if (content) pop.append(content);
  root.append(pop);
  const close = () => {
    if (pop.hidden) return;
    pop.hidden = true;
    main.setAttribute("aria-expanded", "false");
    if (openPopup?.root === root) openPopup = null;
  };
  const open = () => {
    if (!pop.hidden) return;
    openPopup?.close();
    pop.hidden = false;
    pop.style.left = "0px";
    main.setAttribute("aria-expanded", "true");
    const r = pop.getBoundingClientRect(),
      over = r.right - (document.documentElement.clientWidth - 16);
    if (over > 0) pop.style.left = `${-over}px`;
    openPopup = { root, close };
    pop.querySelector("button, input, [tabindex]")?.focus({ preventScroll: true });
  };
  main.onclick = () => (pop.hidden ? open() : close());
  root.querySelector(".pill-x")?.addEventListener("click", () => {
    close();
    onRemove();
  });
  root.addEventListener("keydown", ev => {
    if (ev.key === "Escape" && !pop.hidden) {
      close();
      main.focus();
      ev.stopPropagation();
    }
  });
  return {
    el: root,
    open,
    close,
    set: (html, active) => {
      main.innerHTML = html;
      root.classList.toggle("on", !!active);
    },
  };
}

// vertical list of choices for a popover; onPick(value)
export function choiceList({ options, value, multiple = false, checks = true, onPick }) {
  const root = document.createElement("div");
  root.className = "choice-list";
  root.setAttribute("role", multiple ? "group" : "radiogroup");
  const draw = v => {
    root.innerHTML = options
      .map(o => {
        const on = multiple ? v.includes(o.value) : v === o.value;
        return `<button type="button" class="choice${on ? " on" : ""}" role="${multiple ? "menuitemcheckbox" : "menuitemradio"}" aria-checked="${on}" data-v="${esc(o.value)}"${o.disabled ? " disabled" : ""}>${checks ? `<span class="choice-check">${on ? svg(CHECK, "") : ""}</span>` : ""}${esc(o.label)}</button>`;
      })
      .join("");
  };
  root.addEventListener("click", ev => {
    const b = ev.target.closest("[data-v]");
    if (b && !b.disabled) onPick(options.find(o => String(o.value) === b.dataset.v).value);
  });
  draw(value);
  return { el: root, set: draw };
}

const FUNNEL = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2 2.75h12l-4.75 5.6v4.9h-2.5v-4.9z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
// columns: [{key, label, actions (header buttons html), align, sortable, firstDir, hidden (not in picker), alwaysShow, wrap, cell(row, i)}]
// filterState(key): null = no funnel in the header, else whether that column's filter is active; onFilter(key) opens it
export function itlTable(
  el,
  { columns, rows, sort, onSort, visible, rowClass = () => "", rowTip = () => "", empty = "No data", filterState = () => null, onFilter },
) {
  const cols = columns.filter(c => !visible || c.hidden || visible.includes(c.key));
  const th = c => {
    const on = sort && sort.key === c.key,
      dir = on ? sort.dir : null,
      fs = filterState(c.key),
      actions =
        (c.actions ?? "") +
        (fs == null
          ? ""
          : `<button type="button" class="th-toggle th-filter${fs ? " on" : ""}" data-f="${c.key}" aria-label="Filter ${esc(c.pickLabel ?? c.label)}" title="Filter">${FUNNEL}</button>`);
    const title = `<span class="ant-table-column-title">${c.label}</span>`,
      sorter = c.sortable
        ? `<span class="ant-table-column-sorter"><span class="ant-table-column-sorter-inner">${svg(CARET_UP, "ant-table-column-sorter-up" + (dir === "asc" ? " active" : ""))}${svg(CARET_DOWN, "ant-table-column-sorter-down" + (dir === "desc" ? " active" : ""))}</span></span>`
        : "";
    const inner = sorter || actions ? `<div class="ant-table-column-sorters">${title}${sorter}${actions}</div>` : title;
    return `<th class="ant-table-cell${c.sortable ? " ant-table-column-has-sorters" : ""}${on ? " ant-table-column-sort" : ""}" style="text-align:${c.align ?? "left"}"${c.sortable ? ` data-k="${c.key}" tabindex="0" aria-sort="${dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"}"` : ""}${c.title ? ` title="${esc(c.title)}"` : ""}>${inner}</th>`;
  };
  let h = `<div class="ItlTable ant-table-wrapper"><div class="ant-table"><table><thead>`;
  h += `<tr>${cols.map(th).join("")}</tr></thead><tbody>`;
  if (!rows.length)
    h += `<tr><td class="ant-table-cell ant-table-empty" colspan="${cols.length}">${esc(empty)}</td></tr>`;
  rows.forEach((r, i) => {
    const tip = rowTip(r);
    h += `<tr class="ant-table-row ${rowClass(r)}"${tip ? ` title="${esc(tip)}"` : ""}>${cols.map(c => `<td class="ant-table-cell${c.wrap ? " wrap" : ""}${sort?.key === c.key ? " ant-table-column-sort" : ""}" style="text-align:${c.align ?? "left"}">${c.cell(r, i)}</td>`).join("")}</tr>`;
  });
  el.innerHTML = h + `</tbody></table></div></div>`;
  el.querySelectorAll("[data-f]").forEach(b => {
    b.addEventListener("click", ev => {
      ev.stopPropagation();
      onFilter(b.dataset.f);
    });
    b.addEventListener("keydown", ev => ev.stopPropagation());
  });
  el.querySelectorAll("th[data-k]").forEach(t => {
    const go = () => {
      const c = columns.find(x => x.key === t.dataset.k),
        first = c.firstDir ?? "desc";
      onSort(
        sort.key !== c.key
          ? { key: c.key, dir: first }
          : sort.dir === first
            ? { key: c.key, dir: first === "asc" ? "desc" : "asc" }
            : null,
      );
    };
    t.addEventListener("click", go);
    t.addEventListener("keydown", ev => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        go();
      }
    });
  });
}
