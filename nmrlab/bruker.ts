// Reading processed 1D spectra from a Bruker TopSpin data folder. Nothing is ever written to that folder: the browser's file
// picker gives read access only. The numbers come from the reader ChemEdit already has (universal/spec/vendors.ts); this file adds
// what a record needs: which values are really in the files, a check that the ppm axis can be trusted, and an exact copy to keep.
import { brukerParams, loadBruker } from "../universal/spec/vendors";
import { baseName, dirName, joinPath, type FileSource } from "../universal/spec/source";
import { ZipSource, zipEntries } from "../universal/spec/mnova";
import { writeZip } from "../universal/chem/elnfile";
import { sha256 } from "../universal/chem/timestamp";

/** Only what is written in the files. A value that is missing there stays undefined; it is never guessed. */
export interface Facts {
  dataset?: string; expno?: number; procno?: number;
  nucleus?: string; frequency?: number; solvent?: string; temperature?: number;
  title?: string; pulse?: string; scans?: number; instrument?: string; acquired?: string;
}
export interface Found { dir: string; pdata: string; facts: Facts; state: "ready" | "2d" | "unprocessed" | "broken"; reason?: string }
export interface Loaded { x: Float64Array; y: Float64Array; sf: number; facts: Facts; hash: string; complex: boolean; meta: [string, string][] }

const FOLDER_LIMIT = 4000;

/** TopSpin on Windows may write the title in the system's code page. */
export function decodeText(buf: ArrayBuffer): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { /* not UTF-8 */ }
  try { return new TextDecoder("big5", { fatal: true }).decode(buf); } catch { return new TextDecoder("latin1").decode(buf); }
}
const num = (m: Map<string, string>, k: string): number | undefined => {
  const raw = (m.get(k) ?? "").trim().split(/\s+/)[0], v = raw === "" ? NaN : Number(raw);
  return Number.isFinite(v) ? v : undefined;
};
const word = (m: Map<string, string>, k: string): string | undefined => {
  const v = (m.get(k) ?? "").replace(/^<|>$/g, "").trim();
  return v && !/^(none|off|unknown|undefined|not[_ ]?defined|<>)$/i.test(v) ? v : undefined;
};
const whole = (s: string) => (/^\d+$/.test(s) ? parseInt(s, 10) : undefined);

/** What acqus, procs and the folder names say. */
export async function readFacts(src: FileSource, dir: string, pdata: string): Promise<{ facts: Facts; acqus: Map<string, string>; procs: Map<string, string> }> {
  const acqus = brukerParams(decodeText(await src.readBinary(joinPath(dir, "acqus"))));
  const p = joinPath(dir, pdata), procs = await src.exists(joinPath(p, "procs")) ? brukerParams(decodeText(await src.readBinary(joinPath(p, "procs")))) : new Map<string, string>();
  const te = num(acqus, "TE"), date = num(acqus, "DATE"), parent = dirName(dir), ns = num(acqus, "NS");
  const title = await src.exists(joinPath(p, "title")) ? decodeText(await src.readBinary(joinPath(p, "title"))).trim().split(/\r?\n/)[0]?.trim() : "";
  return {
    acqus, procs,
    facts: {
      dataset: parent ? baseName(parent) : undefined, expno: whole(baseName(dir)), procno: whole(baseName(pdata)),
      nucleus: word(acqus, "NUC1"), frequency: num(acqus, "SFO1"), solvent: word(acqus, "SOLVENT"),
      temperature: te !== undefined && te > 0 ? Math.round(te * 10) / 10 : undefined, // 0 K = the unit was not connected
      title: title || undefined, pulse: word(acqus, "PULPROG"), scans: ns && ns > 0 ? ns : undefined, instrument: word(acqus, "INSTRUM"),
      acquired: date && date > 0 ? new Date(date * 1000).toISOString() : undefined,
    },
  };
}

/** Why this spectrum must not be drawn: without these values the ppm axis would be a guess. */
export function axisProblem(procs: Map<string, string>, bytes: number): string | null {
  const need = ["SF", "OFFSET", "SW_P", "SI"].filter((k) => num(procs, k) === undefined);
  if (need.length) return `procs has no ${need.join(", ")}`;
  if (num(procs, "SF")! <= 0 || num(procs, "SW_P")! <= 0 || num(procs, "SI")! < 16) return "procs has impossible values for SF, SW_p or SI";
  const type = num(procs, "DTYPP") ?? 0;
  if (type !== 0 && type !== 2) return `the number type DTYPP = ${type} is not known`;
  const want = num(procs, "SI")! * (type === 2 ? 8 : 4);
  return bytes === want ? null : `1r has ${bytes} bytes, but procs says ${want}. The copy may be incomplete`;
}

/** Every EXPNO / PROCNO below the chosen folder (the data set, one EXPNO, or a folder with several data sets). */
export async function listDatasets(src: FileSource, root = ""): Promise<Found[]> {
  const out: Found[] = []; let seen = 0;
  const num0 = (a: string, b: string) => baseName(a).localeCompare(baseName(b), "en", { numeric: true });
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 6 || ++seen > FOLDER_LIMIT) return;
    const l = await src.list(dir), names = new Set(l.files.map(baseName));
    if (names.has("acqus")) { await experiment(dir, names); return; }
    for (const f of l.folders.filter((x) => !baseName(x).startsWith(".")).sort(num0)) await walk(f, depth + 1);
  };
  const experiment = async (dir: string, names: Set<string>) => {
    const flat = names.has("ser") || names.has("acqu2s");
    const pd = await src.list(joinPath(dir, "pdata")).catch(() => ({ files: [], folders: [] as string[] }));
    let any = false;
    for (const p of pd.folders.sort(num0)) {
      const pdata = `pdata/${baseName(p)}`, has1r = await src.exists(joinPath(p, "1r")), has2 = await src.exists(joinPath(p, "2rr"));
      if (!has1r && !has2) continue;
      any = true;
      try {
        const { facts, procs } = await readFacts(src, dir, pdata);
        if (flat || has2) { out.push({ dir, pdata, facts, state: "2d" }); continue; }
        const why = axisProblem(procs, (await src.readBinary(joinPath(p, "1r"))).byteLength);
        out.push({ dir, pdata, facts, state: why ? "broken" : "ready", reason: why ?? undefined });
      } catch (e) { out.push({ dir, pdata, facts: { expno: whole(baseName(dir)) }, state: "broken", reason: e instanceof Error ? e.message : String(e) }); }
    }
    if (any) return;
    const { facts } = await readFacts(src, dir, "pdata/1").catch(() => ({ facts: { expno: whole(baseName(dir)) } as Facts }));
    out.push({ dir, pdata: "", facts: { ...facts, procno: undefined }, state: flat ? "2d" : "unprocessed" });
  };
  await walk(root, 0);
  return out;
}

export async function loadProcessed(src: FileSource, dir: string, pdata: string): Promise<Loaded> {
  const raw = await src.readBinary(joinPath(joinPath(dir, pdata), "1r"));
  const { facts, procs } = await readFacts(src, dir, pdata), why = axisProblem(procs, raw.byteLength);
  if (why) throw new Error(why);
  const s = await loadBruker(src, dir, pdata, false);
  return { x: s.x, y: s.y, sf: num(procs, "SF")!, facts, hash: await sha256(new Uint8Array(raw)), complex: !!s.yi, meta: s.meta };
}

// ---------------------------------------------------------------- the copy that is kept in the vault

/** Files of one spectrum that are kept: the measurement, the processing and what TopSpin noted about them. */
const ACQ = ["acqus", "acqu", "fid", "pulseprogram", "uxnmr.par", "format.temp"];
const PROC = ["1r", "1i", "procs", "proc", "title", "intrng", "integrals.txt", "peaklist.xml", "peakrng", "auditp.txt"];

/** One .zip with byte-for-byte copies, in TopSpin's own folder layout: unpacked, it is the same data set again. */
export async function packOriginal(src: FileSource, f: Found, withFid = true): Promise<Uint8Array> {
  const top = [f.facts.dataset, baseName(f.dir)].filter(Boolean).join("/"), files: Array<{ path: string; data: Uint8Array }> = [];
  const add = async (from: string, to: string) => { if (await src.exists(from)) files.push({ path: `${top}/${to}`, data: new Uint8Array(await src.readBinary(from)) }); };
  for (const n of ACQ) if (withFid || n !== "fid") await add(joinPath(f.dir, n), n);
  for (const n of PROC) await add(joinPath(joinPath(f.dir, f.pdata), n), `${f.pdata}/${n}`);
  return writeZip(files);
}
export async function openPacked(buf: ArrayBuffer): Promise<Loaded> {
  const src = new ZipSource(buf, zipEntries(buf)), found = (await listDatasets(src)).filter((f) => f.state !== "2d");
  const f = found.find((x) => x.state === "ready") ?? found[0];
  if (!f) throw new Error("No processed 1D Bruker spectrum in this file");
  if (f.state !== "ready") throw new Error(f.reason ?? "There is no processed spectrum (1r)");
  return loadProcessed(src, f.dir, f.pdata);
}
/** "EXP-001_ds_10_1.bruker.zip": the names that find the data set again. */
export function packedName(f: Found, batch = ""): string {
  const clean = (s: string) => s.replace(/[\\/:*?"<>|#^[\]\s]+/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  return [batch, f.facts.dataset ?? "", String(f.facts.expno ?? baseName(f.dir)), String(f.facts.procno ?? 1)].map(clean).filter(Boolean).join("_") + ".bruker.zip";
}
