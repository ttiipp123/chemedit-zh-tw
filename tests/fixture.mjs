// Synthetic Bruker TopSpin data (no measured data): processed 1D spectra written in TopSpin's file layout.
// Usage: node tests/fixture.mjs <empty folder>   → <folder>/synthetic-1/{10,11,12,20,30,40}
import fs from "node:fs";
import path from "node:path";

/** lines: [ppm, height, width in Hz] */
export const SETS = {
  // ethyl acetate-like pattern: q 4.12 (2H), s 2.04 (3H), t 1.26 (3H), J = 7.1 Hz, and a solvent line at 7.26
  10: { nuc: "1H", sf: 400.13, sfo1: 400.1324, solvent: "CDCl3", te: 298.1, offset: 12, sw: 14, si: 65536, title: "合成測試 ¹H（非實測）", signals: [[4.12, "q", 7.1, 2], [2.04, "s", 0, 3], [1.26, "t", 7.1, 3], [7.26, "s", 0, 0.4]] },
  11: { nuc: "13C", sf: 100.6128, sfo1: 100.6228, solvent: "CDCl3", te: 298.1, offset: 220, sw: 240, si: 65536, title: "synthetic 13C", signals: [[171.1, "s", 0, 0.6], [77.16, "s", 0, 2], [60.4, "s", 0, 3], [21.0, "s", 0, 2.6], [14.2, "s", 0, 3]] },
  12: { nuc: "31P", sf: 161.9755, sfo1: 161.9674, solvent: "", te: 0, offset: 100, sw: 200, si: 32768, title: "", float: true, signals: [[29.5, "s", 0, 1], [-5.6, "d", 20, 1]] },
};
const TREE = { s: [[0, 1]], d: [[-0.5, 1], [0.5, 1]], t: [[-1, 1], [0, 2], [1, 1]], q: [[-1.5, 1], [-0.5, 3], [0.5, 3], [1.5, 1]] };
export function make(set) {
  const { sf, offset, sw, si } = set, y = new Float64Array(si); let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
  for (let i = 0; i < si; i++) y[i] = rnd() * 6e3;
  const w = (set.nuc === "1H" ? 1.0 : 3) / sf / 2; // half width in ppm
  for (const [c, m, J, n] of set.signals) { const t = TREE[m], tot = t.reduce((a, b) => a + b[1], 0); for (const [k, r] of t) { const at = c + (k * J) / sf, h = (n * 3e7 * r) / tot; for (let i = 0; i < si; i++) { const d = (offset - (i * sw) / si - at) / w; if (Math.abs(d) < 4000) y[i] += h / (1 + d * d); } } }
  return y;
}
export function write(root) {
  const put = (p, d) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, d); };
  for (const [exp, s] of Object.entries(SETS)) {
    const dir = path.join(root, "synthetic-1", exp), y = make(s), nc = s.float ? 0 : -2, buf = Buffer.alloc(s.si * (s.float ? 8 : 4)), im = Buffer.alloc(buf.length);
    for (let i = 0; i < s.si; i++) if (s.float) buf.writeDoubleLE(y[i], i * 8); else buf.writeInt32LE(Math.round(y[i] / 2 ** nc), i * 4);
    put(path.join(dir, "acqus"), `##TITLE= Parameter file, synthetic\n##JCAMPDX= 5.0\n##$BF1= ${s.sf}\n##$BYTORDA= 0\n##$D= (0..3)\n0 1 0.03 0\n##$DATE= 1798588800\n##$DTYPA= 0\n##$INSTRUM= <synthetic>\n##$NS= 16\n##$NUC1= <${s.nuc}>\n##$PULPROG= <zg30>\n##$SFO1= ${s.sfo1}\n##$SOLVENT= <${s.solvent}>\n##$SW_h= ${s.sw * s.sf}\n##$TD= 1024\n##$TE= ${s.te}\n##END=\n`);
    put(path.join(dir, "fid"), Buffer.alloc(4096));
    put(path.join(dir, "pdata/1/1r"), buf); put(path.join(dir, "pdata/1/1i"), im);
    put(path.join(dir, "pdata/1/procs"), `##TITLE= Parameter file, synthetic\n##$BYTORDP= 0\n##$DTYPP= ${s.float ? 2 : 0}\n##$LB= 0.3\n##$NC_proc= ${nc}\n##$OFFSET= ${s.offset}\n##$SF= ${s.sf}\n##$SI= ${s.si}\n##$SW_p= ${s.sw * s.sf}\n##END=\n`);
    if (s.title) put(path.join(dir, "pdata/1/title"), s.title + "\n");
  }
  const a = path.join(root, "synthetic-1");
  // 20: 2D (ser), 30: only a FID, 40: 1r cut off in the middle
  put(path.join(a, "20/acqus"), "##$NUC1= <1H>\n##$SFO1= 400.13\n"); put(path.join(a, "20/acqu2s"), "##$NUC1= <13C>\n"); put(path.join(a, "20/ser"), Buffer.alloc(64)); put(path.join(a, "20/pdata/1/procs"), "##$SI= 16\n"); put(path.join(a, "20/pdata/1/2rr"), Buffer.alloc(64));
  put(path.join(a, "30/acqus"), "##$NUC1= <1H>\n##$SFO1= 400.13\n##$TD= 16\n"); put(path.join(a, "30/fid"), Buffer.alloc(64));
  fs.cpSync(path.join(a, "10"), path.join(a, "40"), { recursive: true }); fs.truncateSync(path.join(a, "40/pdata/1/1r"), 1000);
}
if (process.argv[1]?.endsWith("fixture.mjs")) { const to = process.argv[2]; if (!to || (fs.existsSync(to) && fs.readdirSync(to).length)) { console.error("Give an empty folder"); process.exit(2); } write(to); console.log("written:", to); }
