// Tests of the native NMR part with synthetic Bruker data. Run by tests/run.mjs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { LocalSource } from "../universal/spec/source";
import { ZipSource, zipEntries } from "../universal/spec/mnova";
import { listDatasets, loadProcessed, openPacked, packOriginal, packedName, axisProblem, decodeText } from "../nmrlab/bruker";
import { addPeak, addRange, fromYaml, integrals, metaFromFacts, pointsCsv, propose, report, signalsCsv, toYaml, type NmrRecord } from "../nmrlab/model";
import { clampView, fullView, plotSvg, ppmOf, spread, xOf } from "../nmrlab/plot";
import { write } from "./fixture.mjs";

let bad = 0, n = 0;
const ok = (name: string, v: boolean, extra: unknown = "") => { n++; if (!v) { bad++; console.error("FAIL", name, extra); } };
const near = (name: string, a: number | undefined, b: number, tol: number) => ok(name, a !== undefined && Math.abs(a - b) <= tol, `${a} instead of ${b}`);

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nmrlab-"));
write(root);
const tree = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tree(path.join(d, e.name)) : [path.join(d, e.name)]));
const digest = () => createHash("sha256").update(tree(root).sort().map((f) => f + createHash("sha256").update(fs.readFileSync(f)).digest("hex") + fs.statSync(f).mtimeMs).join("\n")).digest("hex");
const before = digest();
const source = (from = root) => new LocalSource(tree(from).map((f) => ({ file: new File([new Uint8Array(fs.readFileSync(f))], path.basename(f)), path: path.relative(path.dirname(from), f).replace(/\\/g, "/") })));

(async () => {
  const src = source(path.join(root, "synthetic-1")), all = await listDatasets(src), by = (e: number) => all.find((f) => f.facts.expno === e)!;
  ok("all experiments found in order", all.map((f) => f.facts.expno).join() === "10,11,12,20,30,40", all.map((f) => f.facts.expno));
  ok("states", all.map((f) => f.state).join() === "ready,ready,ready,2d,unprocessed,broken", all.map((f) => f.state));
  ok("a cut-off 1r is refused with the reason", /1000 bytes/.test(by(40).reason ?? ""), by(40).reason);
  await loadProcessed(src, by(40).dir, "pdata/1").then(() => ok("cut-off 1r must not load", false), () => ok("cut-off 1r does not load", true));
  const h = by(10).facts;
  ok("facts of 1H", h.nucleus === "1H" && h.solvent === "CDCl3" && h.temperature === 298.1 && h.procno === 1 && h.dataset === "synthetic-1" && h.title === "合成測試 ¹H（非實測）", h);
  ok("missing solvent and temperature stay open", by(12).facts.solvent === undefined && by(12).facts.temperature === undefined && by(12).facts.title === undefined, by(12).facts);
  const alone = await listDatasets(source(path.join(root, "synthetic-1", "10")));
  ok("one EXPNO alone: the data set name is not known", alone.length === 1 && alone[0].facts.expno === 10 && alone[0].facts.dataset === undefined, alone[0]);
  ok("no SF in procs: no axis", /SF/.test(axisProblem(new Map([["OFFSET", "1"], ["SW_P", "1"], ["SI", "16"]]), 64) ?? ""));
  ok("Big5 title", decodeText(new Uint8Array([0xb9, 0xea, 0xc5, 0xe7]).buffer) === "實驗");

  // ---- 1H
  const d = await loadProcessed(src, by(10).dir, "pdata/1");
  near("first point = OFFSET", d.x[0], 12, 1e-9); near("last point", d.x[d.x.length - 1], -2, 3e-4); ok("imaginary part seen", d.complex);
  const rec = (facts = h, f = by(10)): NmrRecord => fromYaml({ file: packedName(f, "EXP-001"), ...metaFromFacts(facts) });
  const r = rec();
  ok("file name", r.file === "EXP-001_synthetic-1_10_1.bruker.zip", r.file);
  const q = addRange(r, d, 4.0, 4.25), t = addRange(r, d, 1.15, 1.37), s = addRange(r, d, 1.95, 2.13);
  near("q position", q.shift, 4.12, 0.001); ok("q", q.mult === "q", q); near("q J", q.J?.[0], 7.1, 0.15);
  near("t position", t.shift, 1.26, 0.001); ok("t", t.mult === "t", t); near("t J", t.J?.[0], 7.1, 0.15);
  ok("s", s.mult === "s" && !s.J, s);
  ok("sorted by shift", r.signals.map((x) => x.id).join() === "S1,S3,S2");
  ok("nothing normalised without a reference", [...integrals(r, d).values()].every((v) => v.norm === undefined && v.area > 0));
  r.reference = { id: s.id, value: 3 };
  const v = integrals(r, d); near("reference = 3", v.get(s.id)?.norm, 3, 1e-9); near("q ≈ 2", v.get(q.id)?.norm, 2, 0.08); near("t ≈ 3", v.get(t.id)?.norm, 3, 0.08);
  ok("H is never filled in by itself", r.signals.every((x) => x.nH === undefined) && !/\dH/.test(report(r).text.replace("¹H", "")) && report(r).openH === 3, report(r).text);
  q.nH = 2; s.nH = 3; t.nH = 3;
  ok("report", report(r).text === "¹H NMR (400 MHz, CDCl₃) δ 4.12 (q, J = 7.1 Hz, 2H), 2.04 (s, 3H), 1.26 (t, J = 7.1 Hz, 3H).", report(r).text);
  const peak = addPeak(r, d, 7.262, 0.02); near("clicked peak", peak?.shift, 7.26, 0.001); ok("a peak alone has no area", integrals(r, d).get(peak!.id) === undefined);
  ok("no peak in the noise", addPeak(r, d, 9.5, 0.002) === null); ok("not twice", addPeak(r, d, 7.26, 0.02) === null);

  const p = rec(), made = propose(p, d);
  ok("proposal finds the four signals", made.length === 4 && made.every((x) => x.origin === "auto"), made.map((x) => x.shift));
  ok("near the solvent: uncertain, with the reason", made.some((x) => x.kind === "uncertain" && /7\.26/.test(x.note ?? "")));
  const keep = JSON.stringify(p.signals); ok("a second proposal changes nothing", propose(p, d).length === 0 && JSON.stringify(p.signals) === keep);
  ok("uncertain signals are left out of the report", report(p).left === 1);

  // ---- 13C and 31P
  const c = await loadProcessed(src, by(11).dir, "pdata/1"), rc = rec(by(11).facts, by(11)); propose(rc, c);
  ok("13C: five signals, no multiplicity, no J, no H", rc.signals.length === 5 && rc.signals.every((x) => !x.mult && !x.J && !x.nH), rc.signals);
  ok("13C is not normalised", [...integrals(rc, c).values()].every((x) => x.norm === undefined) && report(rc).openH === 0);
  ok("13C report", report(rc).text === "¹³C NMR (101 MHz, CDCl₃) δ 171.1, 60.4, 21.0, 14.2.", report(rc).text);
  const ph = await loadProcessed(src, by(12).dir, "pdata/1"), rp = rec(by(12).facts, by(12)); propose(rp, ph);
  near("31P, 64-bit data", rp.signals[0]?.shift, 29.5, 0.02); ok("31P d", rp.signals[1]?.mult === "d", rp.signals[1]); near("31P J", rp.signals[1]?.J?.[0], 20, 1);
  ok("31P report without solvent", report(rp).text.startsWith("³¹P NMR (162 MHz) δ 29.5"), report(rp).text);

  // ---- the copy in the vault
  const zip = await packOriginal(src, by(10)), buf = zip.buffer as ArrayBuffer, zs = new ZipSource(buf, zipEntries(buf));
  ok("copy has the measurement and the processing", ["acqus", "fid", "pdata/1/1r", "pdata/1/1i", "pdata/1/procs", "pdata/1/title"].every((f) => zs.paths.includes(`synthetic-1/10/${f}`)), zs.paths);
  for (const f of zs.paths) ok(`byte for byte: ${f}`, Buffer.compare(Buffer.from(await zs.readBinary(f)), fs.readFileSync(path.join(root, f))) === 0);
  const again = await openPacked(buf);
  ok("the copy gives the same spectrum", again.hash === d.hash && again.x.length === d.x.length && again.y.every((y, i) => y === d.y[i]) && again.facts.expno === 10);
  ok("the chosen folder is unchanged", digest() === before);

  // ---- note text
  const y = toYaml(r, d) as Record<string, unknown>, back = fromYaml(JSON.parse(JSON.stringify(y)));
  ok("read back the same", JSON.stringify(toYaml(back, d)) === JSON.stringify(y));
  ok("unknown keys stay", (toYaml(fromYaml({ file: "a", future: { x: 1 } })) as { future?: { x: number } }).future?.x === 1);
  const odd = fromYaml({ file: "[[a.zip]]", signals: ["x", null, { shift: "abc" }, { id: "S1", shift: 1 }, { id: "S1", shift: "2.5", from: 1, to: 3, J: 7 }], reference: { id: "S9", value: 3 } });
  ok("damaged input", odd.file === "a.zip" && odd.signals.length === 2 && odd.signals[1].id !== "S1" && odd.signals[1].from === 3 && odd.reference === undefined, odd);

  // ---- tables and drawing
  r.signals[0].note = '=1+1, "x"'; r.signals[1].assign = "OCH₂ 乙氧基";
  const csv = signalsCsv(r, d); ok("CSV", csv.startsWith("\uFEFFid,") && csv.includes('"\'=1+1, ""x"""') && csv.includes("OCH₂ 乙氧基") && csv.trim().split("\r\n").length === 5, csv);
  ok("points of a range", pointsCsv(d, [1, 2]).split("\r\n").length > 4000 && pointsCsv(d).trim().split("\r\n").length === d.x.length + 1);
  const view = fullView(d.x); ok("ppm grows to the left", xOf(10, view, 800) < xOf(1, view, 800)); near("there and back", ppmOf(xOf(3.3, view, 800), view, 800), 3.3, 1e-9);
  const cl = clampView({ hi: 40, lo: 10, gain: 1 }, d.x); ok("view stays inside", cl.hi <= 12 && cl.lo >= -2.001);
  const at = spread([10, 11, 12, 300], 13, 0, 320); ok("labels do not cover each other", at.every((a, i) => at.every((b, j) => i === j || Math.abs(a - b) >= 12.99)), at);
  const svg = plotSvg(d, r, { width: 900, height: 320, view, file: { title: "¹H <測試> & \"x\"", desc: "重繪" } });
  ok("SVG is a vector file with its source", svg.startsWith("<svg") && svg.includes("<desc>") && svg.includes("&lt;測試&gt; &amp;") && !/<image|NaN|Infinity|undefined/.test(svg) && svg.length < 200000, svg.length);
  if (process.env.NMR_SVG) fs.writeFileSync(process.env.NMR_SVG, svg);

  fs.rmSync(root, { recursive: true, force: true });
  console.log(`nmr: ${n - bad} of ${n} checks passed`); if (bad) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
