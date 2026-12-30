// The record of one measured spectrum: what stands in the ```nmr-lab block of a note. Plain values without Obsidian, so that it can be tested.
// Every number says where it comes from: origin "auto" = calculated from 1r with the stored range, "manual" = typed or picked by a person.
import { analyzeMultiplet, estimateNoise, findRegions, integrate, nearestMax, valueAt } from "../universal/spec/processing";
import { WATER, solventByName } from "../universal/spec/types";
import type { Facts, Loaded } from "./bruker";

export type Kind = "signal" | "solvent" | "impurity" | "uncertain";
export const KINDS: Kind[] = ["signal", "solvent", "impurity", "uncertain"];
export const MULTS = ["", "s", "d", "t", "q", "p", "hept", "dd", "dt", "td", "ddd", "m", "br s", "br d"];

export interface Signal {
  id: string; kind: Kind; origin: "auto" | "manual";
  shift: number; from?: number; to?: number;
  mult?: string; J?: number[]; lines?: number[];
  /** number of hydrogens as stated by the user, never filled in by itself */
  nH?: number;
  atoms?: number[]; assign?: string; note?: string;
}
export type MetaKey = "batch" | "sample" | "nucleus" | "frequency" | "solvent" | "temperature" | "dataset" | "expno" | "procno" | "title";
export const META: MetaKey[] = ["batch", "sample", "nucleus", "frequency", "solvent", "temperature", "dataset", "expno", "procno", "title"];
export interface NmrRecord {
  file: string; sha256?: string; imported?: string;
  meta: Partial<Record<MetaKey, string>>;
  /** fields a person typed or changed; all others were read from the files */
  manual: MetaKey[];
  structure?: string;
  /** signal whose area is set to `value`; without it no integral is normalised */
  reference?: { id: string; value: number };
  signals: Signal[];
  /** keys this version does not know: kept as they are */
  rest: Record<string, unknown>;
}

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "").trim();
const number = (v: unknown): number | undefined => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN; return Number.isFinite(n) ? n : undefined; };
const numbers = (v: unknown): number[] | undefined => { const a = (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]).map(number).filter((x): x is number => x !== undefined); return a.length ? a : undefined; };
const round = (n: number, d: number) => Number(n.toFixed(d));
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function fromYaml(o: Record<string, unknown>): NmrRecord {
  const known = new Set<string>(["file", "sha256", "imported", "manual", "structure", "reference", "signals", ...META]), ids = new Set<string>();
  const meta: NmrRecord["meta"] = {};
  for (const k of META) { const v = str(o[k]); if (v) meta[k] = v; }
  const signals = (Array.isArray(o.signals) ? o.signals : []).filter(isObject).flatMap((s): Signal[] => {
    const from = number(s.from), to = number(s.to), shift = number(s.shift) ?? (from !== undefined && to !== undefined ? (from + to) / 2 : undefined);
    if (shift === undefined) return [];
    let id = str(s.id) || "S1"; for (let n = 1; ids.has(id); n++) id = `S${n}`; ids.add(id);
    const kind = KINDS.includes(s.kind as Kind) ? (s.kind as Kind) : "signal", n = number(s.nH);
    return [{ id, kind, origin: s.origin === "auto" ? "auto" : "manual", shift, ...(from !== undefined && to !== undefined ? { from: Math.max(from, to), to: Math.min(from, to) } : {}), mult: str(s.mult) || undefined, J: numbers(s.J), lines: numbers(s.lines), nH: n !== undefined && n > 0 ? n : undefined, atoms: numbers(s.atoms), assign: str(s.assign) || undefined, note: str(s.note) || undefined }];
  });
  const r = isObject(o.reference) ? { id: str(o.reference.id), value: number(o.reference.value) ?? 0 } : null;
  return {
    file: str(o.file).replace(/^!?\[\[|\]\]$/g, ""), sha256: str(o.sha256) || undefined, imported: str(o.imported) || undefined, meta,
    manual: (Array.isArray(o.manual) ? o.manual.map(str) : []).filter((k): k is MetaKey => META.includes(k as MetaKey)),
    structure: str(o.structure) || undefined, reference: r && r.value > 0 && signals.some((s) => s.id === r.id && s.from !== undefined) ? { id: r.id, value: r.value } : undefined,
    signals, rest: Object.fromEntries(Object.entries(o).filter(([k]) => !known.has(k))),
  };
}

/** The object that is written into the note. With the spectrum at hand, area and integral are written too, for readers without this plugin. */
export function toYaml(r: NmrRecord, data?: { x: Float64Array; y: Float64Array }): Record<string, unknown> {
  const val = data ? integrals(r, data) : null;
  const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)));
  return clean({
    file: r.file, ...Object.fromEntries(META.map((k) => [k, r.meta[k]])), manual: r.manual, structure: r.structure, reference: r.reference,
    signals: r.signals.map((s) => { const v = val?.get(s.id); return clean({ id: s.id, kind: s.kind, origin: s.origin, shift: round(s.shift, 4), from: s.from === undefined ? undefined : round(s.from, 4), to: s.to === undefined ? undefined : round(s.to, 4), mult: s.mult, J: s.J?.map((j) => round(j, 1)), lines: s.lines?.map((p) => round(p, 4)), area: v ? Number(v.area.toPrecision(6)) : undefined, integral: v?.norm === undefined ? undefined : round(v.norm, 3), nH: s.nH, atoms: s.atoms, assign: s.assign, note: s.note }); }),
    sha256: r.sha256, imported: r.imported, ...r.rest,
  });
}

export function metaFromFacts(f: Facts): NmrRecord["meta"] {
  const s = (v: string | number | undefined) => (v === undefined ? undefined : String(v));
  return Object.fromEntries(Object.entries({ nucleus: f.nucleus, frequency: f.frequency === undefined ? undefined : `${round(f.frequency, 4)} MHz`, solvent: f.solvent, temperature: f.temperature === undefined ? undefined : `${f.temperature} K`, dataset: f.dataset, expno: s(f.expno), procno: s(f.procno), title: f.title }).filter(([, v]) => v)) as NmrRecord["meta"];
}

export const isProton = (n: string | undefined) => /^(1H|H1)$/i.test((n ?? "").trim());
export const nucleusLabel = (n: string | undefined) => (n ?? "").replace(/^\d+/, (d) => [...d].map((c) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[+c]).join(""));
/** Numbers of a shift: two decimals for ¹H, one for the others (three and two in the table). */
export const shiftText = (v: number, nucleus: string | undefined, more = 0) => v.toFixed((isProton(nucleus) ? 2 : 1) + more);
export const nextId = (r: NmrRecord) => { let n = 1; while (r.signals.some((s) => s.id === `S${n}`)) n++; return `S${n}`; };
const sorted = (l: Signal[]) => [...l].sort((a, b) => b.shift - a.shift);

export interface Value { area: number; norm?: number }
/** Area = sum of the points of 1r in the range × distance of the points, without baseline correction. Normalised only against a chosen signal. */
export function integrals(r: NmrRecord, d: { x: Float64Array; y: Float64Array }): Map<string, Value> {
  const out = new Map<string, Value>(), lo = Math.min(d.x[0], d.x[d.x.length - 1]), hi = Math.max(d.x[0], d.x[d.x.length - 1]);
  for (const s of r.signals) if (s.from !== undefined && s.to !== undefined && s.from <= hi + 0.01 && s.to >= lo - 0.01) out.set(s.id, { area: integrate(d.x, d.y, s.from, s.to) });
  const ref = r.reference ? out.get(r.reference.id)?.area : undefined;
  if (r.reference && ref !== undefined && ref > 0) for (const v of out.values()) v.norm = (v.area / ref) * r.reference.value;
  return out;
}

type Data = Pick<Loaded, "x" | "y" | "sf">;
/** Multiplicity and J (Hz) of a range. J = distance of the lines in ppm × SF. ¹³C is measured decoupled as a rule: nothing is proposed there. */
export function analyse(d: Data, from: number, to: number, nucleus: string | undefined): Pick<Signal, "shift" | "mult" | "J" | "lines"> {
  const m = analyzeMultiplet(d.x, d.y, from, to, d.sf, estimateNoise(d.y));
  if (!m.peaks.length) { let k = -1, best = -Infinity; for (let i = 0; i < d.x.length; i++) if (d.x[i] <= Math.max(from, to) && d.x[i] >= Math.min(from, to) && d.y[i] > best) { best = d.y[i]; k = i; } return { shift: k < 0 ? (from + to) / 2 : d.x[k] }; }
  const strongest = m.peaks.reduce((a, b) => (valueAt(d.x, d.y, b) > valueAt(d.x, d.y, a) ? b : a));
  if (/^13C$/i.test(nucleus ?? "")) return { shift: strongest, lines: m.peaks };
  return { shift: m.mult === "m" ? (Math.max(from, to) + Math.min(from, to)) / 2 : m.center, mult: m.mult, J: m.J.length ? m.J : undefined, lines: m.peaks };
}
export function addRange(r: NmrRecord, d: Data, a: number, b: number, origin: Signal["origin"] = "manual"): Signal {
  const from = Math.max(a, b), to = Math.min(a, b), s: Signal = { id: nextId(r), kind: "signal", origin, from, to, ...analyse(d, from, to, r.meta.nucleus) };
  r.signals = sorted([...r.signals, s]);
  return s;
}
/** The highest point near the click, or null when there is none above the noise. */
export function addPeak(r: NmrRecord, d: Data, at: number, width: number): Signal | null {
  const p = nearestMax(d.x, d.y, at, width);
  if (p === null || valueAt(d.x, d.y, p) < estimateNoise(d.y) * 3 || r.signals.some((s) => s.from === undefined && Math.abs(s.shift - p) < 1e-4)) return null;
  const s: Signal = { id: nextId(r), kind: "signal", origin: "manual", shift: p }; hintAt(r, s);
  r.signals = sorted([...r.signals, s]);
  return s;
}
/** Known positions of the residual solvent and of water in it. Only a hint: the signal is marked "uncertain", not "solvent". */
export function solventHint(shift: number, nucleus: string | undefined, solvent: string | undefined): { name: string; at: number } | null {
  const s = solventByName(solvent); if (!s) return null;
  const h = isProton(nucleus), list = h ? s.h.map((at) => ({ name: s.name, at })) : /^13C$/i.test(nucleus ?? "") ? s.c.map((at) => ({ name: s.name, at })) : [];
  if (h && WATER[s.name]) list.push({ name: "H₂O", at: WATER[s.name] });
  return list.find((q) => Math.abs(q.at - shift) <= (h ? 0.04 : 0.5)) ?? null;
}
function hintAt(r: NmrRecord, s: Signal) { const h = solventHint(s.shift, r.meta.nucleus, r.meta.solvent); if (h) { s.kind = "uncertain"; s.note = `≈ ${h.name} ${h.at} ppm ?`; } }
/** Proposed ranges. What is already there stays untouched, and everything new is marked "auto". */
export function propose(r: NmrRecord, d: Data, sensitivity = 12): Signal[] {
  let top = 0; for (const v of d.y) if (v > top) top = v;
  const made: Signal[] = [];
  for (const [a, b] of findRegions(d.x, d.y, d.sf, sensitivity, top * 0.003)) {
    const from = Math.max(a, b), to = Math.min(a, b);
    if (r.signals.some((s) => (s.from === undefined ? s.shift <= from && s.shift >= to : s.from >= to && s.to! <= from))) continue;
    const s = addRange(r, d, from, to, "auto"); hintAt(r, s);
    made.push(s);
  }
  return made;
}

/** "CDCl3" → "CDCl₃", as it is printed. */
export const solventText = (s: string | undefined) => solventByName(s)?.name ?? s ?? "";
export interface Report { text: string; left: number; openH: number }
/** One line for the SI. Solvent, impurity and uncertain signals are left out; hydrogens appear only when the user stated them. */
export function report(r: NmrRecord): Report {
  const n = r.meta.nucleus, h = isProton(n), use = sorted(r.signals.filter((s) => s.kind === "signal")), mhz = parseFloat(r.meta.frequency ?? "");
  const item = (s: Signal) => {
    const range = s.mult === "m" && s.from !== undefined && s.to !== undefined, at = range ? `${shiftText(s.from!, n)}–${shiftText(s.to!, n)}` : shiftText(s.shift, n);
    const inside = [s.mult, s.J?.length ? `J = ${s.J.map((j) => j.toFixed(1)).join(", ")} Hz` : "", h && s.nH ? `${s.nH}H` : "", s.assign].filter(Boolean).join(", ");
    return at + (inside ? ` (${inside})` : "");
  };
  const head = [Number.isFinite(mhz) ? `${mhz.toFixed(0)} MHz` : "", solventText(r.meta.solvent)].filter(Boolean).join(", ");
  return { text: use.length ? `${nucleusLabel(n) || "?"} NMR${head ? ` (${head})` : ""} δ ${use.map(item).join(", ")}.` : "", left: r.signals.length - use.length, openH: h ? use.filter((s) => !s.nH).length : 0 };
}

const cell = (v: unknown) => { let s = typeof v === "number" ? String(v) : str(v); if (typeof v !== "number" && /^[=+@\t]|^-(?!\d)/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const table = (rows: unknown[][]) => "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
/** All signals with their source; one row per signal, so that several spectra can be put below each other. */
export function signalsCsv(r: NmrRecord, d: Data): string {
  const v = integrals(r, d), m = r.meta;
  return table([
    ["id", "kind", "origin", "shift_ppm", "from_ppm", "to_ppm", "multiplicity", "J_Hz", "lines_ppm", "area", "integral_normalised", "nH_stated", "atoms", "assignment", "note", "nucleus", "SF_MHz", "solvent", "temperature", "batch", "dataset", "EXPNO", "PROCNO", "file", "sha256_1r"],
    ...r.signals.map((s) => [s.id, s.kind, s.origin, round(s.shift, 4), s.from === undefined ? "" : round(s.from, 4), s.to === undefined ? "" : round(s.to, 4), s.mult, s.J?.map((j) => j.toFixed(1)).join("; "), s.lines?.map((p) => p.toFixed(4)).join("; "), v.get(s.id) ? Number(v.get(s.id)!.area.toPrecision(6)) : "", v.get(s.id)?.norm === undefined ? "" : round(v.get(s.id)!.norm!, 3), s.nH, s.atoms?.join("; "), s.assign, s.note, m.nucleus, round(d.sf, 6), m.solvent, m.temperature, m.batch, m.dataset, m.expno, m.procno, r.file, r.sha256]),
  ]);
}
/** The points of the spectrum, all of them or those of the shown range. */
export function pointsCsv(d: Data, range?: [number, number]): string {
  const rows: string[] = ["\uFEFFppm,intensity"], lo = range ? Math.min(...range) : -Infinity, hi = range ? Math.max(...range) : Infinity;
  for (let i = 0; i < d.x.length; i++) if (d.x[i] >= lo && d.x[i] <= hi) rows.push(`${d.x[i].toFixed(6)},${d.y[i]}`);
  return rows.join("\r\n") + "\r\n";
}
