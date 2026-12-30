// The spectrum as a vector drawing. The same function makes the drawing on the screen (colours from the theme) and the exported file.
import { indexOf, niceTicks } from "../universal/spec/processing";
import { integrals, nucleusLabel, shiftText, type NmrRecord } from "./model";

export const PAD = { left: 14, right: 14, top: 58, bottom: 52 };
export interface View { hi: number; lo: number; gain: number }
export interface PlotOptions { width: number; height: number; view: View; selected?: string; file?: { title: string; desc: string } }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
/** ppm grows to the left, as in every NMR spectrum. */
export const xOf = (ppm: number, v: View, width: number) => PAD.left + ((v.hi - ppm) / (v.hi - v.lo)) * (width - PAD.left - PAD.right);
export const ppmOf = (px: number, v: View, width: number) => v.hi - ((px - PAD.left) / (width - PAD.left - PAD.right)) * (v.hi - v.lo);
export function fullView(x: Float64Array): View { const a = x[0], b = x[x.length - 1]; return { hi: Math.max(a, b), lo: Math.min(a, b), gain: 1 }; }
/** Keeps the view inside the spectrum and at least a few points wide. */
export function clampView(v: View, x: Float64Array): View {
  const f = fullView(x), min = Math.abs(f.hi - f.lo) * 0.0005, span = Math.min(Math.max(v.hi - v.lo, min), f.hi - f.lo);
  let hi = v.hi; if (v.hi - v.lo < span) hi = (v.hi + v.lo + span) / 2;
  hi = Math.min(f.hi, Math.max(f.lo + span, hi));
  return { hi, lo: hi - span, gain: Math.min(1e5, Math.max(0.05, v.gain)) };
}

/** Lines through the points; when there are more points than pixels, the lowest and the highest of each pixel, so that no peak is lost. */
export function linePath(x: Float64Array, y: Float64Array, v: View, width: number, yPix: (v: number) => number): string {
  let a = indexOf(x, v.hi), b = indexOf(x, v.lo); if (a > b) [a, b] = [b, a];
  a = Math.max(0, a - 1); b = Math.min(x.length - 1, b + 1);
  const pt = (i: number) => `${xOf(x[i], v, width).toFixed(2)} ${yPix(y[i]).toFixed(2)}`, cols = Math.max(50, Math.round((width - PAD.left - PAD.right) * 2)), out: string[] = [];
  if (b - a <= cols * 2) for (let i = a; i <= b; i++) out.push(pt(i));
  else for (let c = 0; c < cols; c++) {
    const i0 = a + Math.floor((c * (b - a + 1)) / cols), i1 = Math.min(b, a + Math.floor(((c + 1) * (b - a + 1)) / cols) - 1);
    let lo = i0, hi = i0; for (let i = i0; i <= i1; i++) { if (y[i] < y[lo]) lo = i; if (y[i] > y[hi]) hi = i; }
    out.push(pt(Math.min(lo, hi))); if (lo !== hi) out.push(pt(Math.max(lo, hi)));
  }
  return "M" + out.join("L");
}
/** Moves labels apart so that none covers another; they stay as close to their place as possible. */
export function spread(at: number[], gap: number, lo: number, hi: number): number[] {
  const order = at.map((v, i) => ({ v, i })).sort((p, q) => p.v - q.v), out = new Array<number>(at.length), step = Math.min(gap, at.length > 1 ? (hi - lo) / (at.length - 1) : gap);
  let last = -Infinity; const pos = order.map((o) => (last = Math.max(o.v, last + step, lo)));
  let next = Infinity; for (let k = pos.length - 1; k >= 0; k--) { pos[k] = Math.min(pos[k], next - step, hi); next = pos[k]; }
  order.forEach((o, k) => { out[o.i] = pos[k]; });
  return out;
}

const PRINT = ".nl-line{fill:none;stroke:#111;stroke-width:1}.nl-int{fill:none;stroke:#3f6a94;stroke-width:1}.nl-band{fill:#3f6a94;fill-opacity:.08}.nl-axis,.nl-br{fill:none;stroke:#333;stroke-width:1}.nl-lead{fill:none;stroke:#888;stroke-width:.6}text{font-family:Arial,Helvetica,sans-serif;font-size:11px;fill:#111}.nl-muted text,text.nl-muted{fill:#555}";

export function plotSvg(d: { x: Float64Array; y: Float64Array }, r: NmrRecord, o: PlotOptions): string {
  const { width: W, height: H, view: v } = o, L = PAD.left, R = W - PAD.right, bottom = H - PAD.bottom, out: string[] = [];
  let i0 = indexOf(d.x, v.hi), i1 = indexOf(d.x, v.lo); if (i0 > i1) [i0, i1] = [i1, i0];
  let top = 0; for (let i = i0; i <= i1; i++) if (d.y[i] > top) top = d.y[i];
  const base = bottom - (bottom - PAD.top) * 0.08, scale = ((base - PAD.top) / (top || 1)) * v.gain, yPix = (q: number) => Math.min(bottom + 1, Math.max(PAD.top - 6, base - q * scale));
  const seen = (hi: number, lo: number) => hi >= v.lo && lo <= v.hi, clip = (p: number) => Math.min(R, Math.max(L, xOf(p, v, W)));
  const vals = integrals(r, d), biggest = Math.max(0, ...[...vals.values()].map((q) => q.area)), n = r.meta.nucleus;

  // ranges, their integral curve and their number below the axis
  const ranges = r.signals.filter((s) => s.from !== undefined && s.to !== undefined && seen(s.from, s.to));
  const mids = spread(ranges.map((s) => (clip(s.from!) + clip(s.to!)) / 2), 30, L + 12, R - 12);
  ranges.forEach((s, k) => {
    const a = clip(s.from!), b = clip(s.to!), val = vals.get(s.id), on = s.id === o.selected ? " is-on" : "", mark = s.kind === "signal" ? "" : " nl-muted";
    let g = `<rect class="nl-band" x="${a.toFixed(1)}" y="${PAD.top - 6}" width="${Math.max(1.5, b - a).toFixed(1)}" height="${bottom - PAD.top + 6}"/>`;
    if (val && val.area > 0 && biggest > 0 && b - a > 2) {
      let p = indexOf(d.x, s.from!), q = indexOf(d.x, s.to!); if (p > q) [p, q] = [q, p];
      const dx = Math.abs(d.x[1] - d.x[0]), h = (base - PAD.top) * 0.42, pts: string[] = [], step = Math.max(1, Math.floor((q - p) / 160)); let sum = 0;
      for (let i = p; i <= q; i++) { sum += d.y[i] * dx; if (((i - p) % step === 0 || i === q) && d.x[i] <= v.hi && d.x[i] >= v.lo) pts.push(`${xOf(d.x[i], v, W).toFixed(1)} ${(base - 14 - (sum / biggest) * h).toFixed(1)}`); }
      if (pts.length > 1) g += `<path class="nl-int" d="M${pts.join("L")}"/>`;
    }
    g += `<path class="nl-br" d="M${a.toFixed(1)} ${bottom + 25}v4H${b.toFixed(1)}v-4M${((a + b) / 2).toFixed(1)} ${bottom + 29}L${mids[k].toFixed(1)} ${bottom + 34}"/>`;
    g += `<text class="nl-val" x="${mids[k].toFixed(1)}" y="${bottom + 46}" text-anchor="middle">${val?.norm === undefined ? esc(s.id) : val.norm.toFixed(2)}</text>`;
    out.push(`<g class="nl-sig${on}${mark}" data-id="${esc(s.id)}">${g}</g>`);
  });

  out.push(`<path class="nl-line" d="${linePath(d.x, d.y, v, W, yPix)}"/>`);

  // shifts above the peaks
  const marks = r.signals.filter((s) => seen(s.shift, s.shift)), tops = spread(marks.map((s) => xOf(s.shift, v, W)), 13, L + 6, R - 6);
  marks.forEach((s, k) => {
    const px = xOf(s.shift, v, W), on = s.id === o.selected ? " is-on" : "", mark = s.kind === "signal" ? "" : " nl-muted";
    out.push(`<g class="nl-sig${on}${mark}" data-id="${esc(s.id)}"><path class="nl-lead" d="M${px.toFixed(1)} ${PAD.top - 7}v-4L${tops[k].toFixed(1)} ${PAD.top - 20}v-3"/><text class="nl-shift" transform="translate(${(tops[k] + 4).toFixed(1)} ${PAD.top - 25}) rotate(-90)">${esc(shiftText(s.shift, n))}</text></g>`);
  });

  const t = niceTicks(v.lo, v.hi, Math.max(3, Math.round(W / 80)));
  let axis = `<path class="nl-axis" d="M${L} ${bottom}H${R}${t.minor.map((p) => `M${xOf(p, v, W).toFixed(1)} ${bottom}v3`).join("")}${t.major.map((p) => `M${xOf(p, v, W).toFixed(1)} ${bottom}v6`).join("")}"/>`;
  for (const p of t.major) { const px = xOf(p, v, W); if (px > L + 8 && px < R - 38) axis += `<text x="${px.toFixed(1)}" y="${bottom + 18}" text-anchor="middle">${p.toFixed(t.decimals).replace("-", "−")}</text>`; }
  out.push(`<g class="nl-ax nl-muted">${axis}<text x="${R}" y="${bottom + 18}" text-anchor="end">${esc(n ? `${nucleusLabel(n)} / ppm` : "ppm")}</text></g>`);

  const f = o.file, open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H + (f ? 22 : 0)}" width="${W}" height="${H + (f ? 22 : 0)}"`;
  if (!f) return `${open} class="nl-svg" role="img">${out.join("")}</svg>`;
  return `${open}><title>${esc(f.title)}</title><desc>${esc(f.desc)}</desc><style>${PRINT}</style><rect width="100%" height="100%" fill="#fff"/><text x="${L}" y="15">${esc(f.title)}</text><g transform="translate(0 22)">${out.join("")}</g></svg>`;
}
