// Small SVG chart helpers for the page. Every chart is drawn at its container's real width (never a scaled
// viewBox, so text stays at its set size on a phone) and redrawn when the container resizes.

const NS = "http://www.w3.org/2000/svg";

/** Creates an SVG element with attributes and appends it to `parent`. */
export function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  if (parent) parent.appendChild(node);
  return node;
}

/** Adds an SVG text node; the content goes in as text, never as markup. */
export function text(parent, x, y, content, attrs = {}) {
  const t = el("text", { x, y, ...attrs }, parent);
  t.textContent = content;
  return t;
}

/** A fresh SVG filling `box`'s width at `height` pixels. */
export function frame(box, height) {
  box.replaceChildren();
  const w = Math.max(240, Math.floor(box.clientWidth));
  const svg = el("svg", { width: w, height, viewBox: `0 0 ${w} ${height}`, role: "img" }, box);
  return { svg, w, h: height };
}

/** Linear scale from [d0, d1] to [r0, r1]. */
export function scale(d0, d1, r0, r1) {
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  const f = (x) => r0 + (x - d0) * k;
  f.invert = (y) => d0 + (y - r0) / (k || 1);
  return f;
}

/** Round tick values covering [min, max], about `count` of them. */
export function ticks(min, max, count = 5) {
  const span = max - min;
  if (!(span > 0)) return [min];
  const raw = span / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
  return out;
}

export const num = (x) => (Number.isFinite(x) ? Math.round(x).toLocaleString("en-US") : "–");
export const pct = (x, digits = 1) => (Number.isFinite(x) ? `${(100 * x).toFixed(digits)}%` : "–");

// --- one shared tooltip ----------------------------------------------------------------------------------

let tip = null;
/** Shows the tooltip near (x, y) in page coordinates with rows of [value, label]. */
export function showTip(x, y, rows) {
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "tip";
    tip.setAttribute("role", "status");
    document.body.appendChild(tip);
  }
  tip.replaceChildren();
  for (const [value, label, key] of rows) {
    const row = document.createElement("div");
    if (key) { const k = document.createElement("span"); k.className = "key"; k.style.background = key; row.appendChild(k); }
    const b = document.createElement("strong");
    b.textContent = value;
    row.appendChild(b);
    if (label) row.appendChild(document.createTextNode(` ${label}`));
    tip.appendChild(row);
  }
  tip.style.display = "block";
  const r = tip.getBoundingClientRect();
  const left = Math.min(window.scrollX + window.innerWidth - r.width - 8, x + 14);
  const top = y - r.height - 12 < window.scrollY ? y + 16 : y - r.height - 12;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${top}px`;
}
export function hideTip() { if (tip) tip.style.display = "none"; }

/** Calls `draw` now and whenever `box` changes width. */
export function redrawOnResize(box, draw) {
  let width = box.clientWidth;
  draw();
  const ro = new ResizeObserver(() => {
    if (Math.abs(box.clientWidth - width) < 2) return;
    width = box.clientWidth;
    draw();
  });
  ro.observe(box);
  return () => ro.disconnect();
}

// --- axes ------------------------------------------------------------------------------------------------

/** Horizontal gridlines with their labels flush left, just above each line. */
export function yGrid(svg, y, values, { x0, x1, format = num, unit = "" } = {}) {
  const g = el("g", { class: "grid" }, svg);
  values.forEach((v, i) => {
    el("line", { x1: x0, x2: x1, y1: y(v), y2: y(v) }, g);
    text(g, x0, y(v) - 4, `${format(v)}${i === values.length - 1 ? unit : ""}`, { class: "tick" });
  });
  return g;
}

/** Tick labels under the plot, kept inside [left, right]. */
export function xLabels(svg, x, values, { y, format = num, left = 0, right = Infinity } = {}) {
  const g = el("g", { class: "xaxis" }, svg);
  for (const v of values) {
    const t = text(g, x(v), y, format(v), { class: "tick", "text-anchor": "middle" });
    const half = t.getComputedTextLength() / 2;
    if (x(v) - half < left) t.setAttribute("x", left + half);
    else if (x(v) + half > right) t.setAttribute("x", right - half);
  }
  return g;
}
