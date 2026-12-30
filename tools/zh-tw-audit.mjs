// Audit of the Traditional Chinese texts. It only reads.   node tools/zh-tw-audit.mjs [--list]
//  1  every text of the source has a translation, with the same placeholders
//  2  each translation really appears at run time: the key is filled with sample values and sent through t()
//  3  every literal text that the build wraps in t() comes out in Chinese (branches and templates included)
//  4  only characters of Traditional Chinese, and no mainland terms
//  5  Ketcher: the same keys and placeholders as the English texts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import esbuild from "esbuild";
import { wrapTexts } from "../universal/i18n/i18n-plugin.mjs";
import { texts } from "../universal/i18n/texts.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), list = process.argv.includes("--list");
const json = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
const zh = json("universal/i18n/zh-TW.json"), not = new Set(json("universal/i18n/not-text.json")), same = new Set(json("tools/zh-tw-same.json"));
let bad = 0; const report = (title, l) => { console.log(`${l.length ? "✗" : "✓"} ${title}${l.length ? `: ${l.length}` : ""}`); for (const x of l.slice(0, list ? 1e9 : 40)) console.log("    " + String(x).replace(/\n/g, "⏎").slice(0, 200)); bad += l.length; };

// 1
const all = [...texts([root]).keys()].filter((k) => !not.has(k)), holes = (s) => (s.match(/\{\d\}|\{\{\w+\}\}/g) ?? []).sort().join();
report(`all ${all.length} texts of the source are translated`, all.filter((k) => !zh[k]));
const plural = (k, v) => { const lost = (k.match(/\{\d\}/g) ?? []).filter((h) => !v.includes(h)); return lost.every((h) => new RegExp(`[a-z)]\\${h.slice(0, -1)}\\}`).test(k)); }; // "{0} step{1}": Chinese has no plural s
/** {n} is "a group"/"groups" or "has"/"have": one form in Chinese. */
const GRAMMAR = new Set(["Formula and mass leave out {0}{1}: not {2} ChemEdit knows.", "{0} of {1} stereocentres in this structure {2} no wedge or hash."]);
report("placeholders fit", Object.entries(zh).filter(([k, v]) => !GRAMMAR.has(k) && holes(k) !== holes(v) && !([...new Set(v.match(/\{\d\}/g) ?? [])].every((h) => k.includes(h)) && plural(k, v))).map(([k, v]) => `${k}  →  ${v}`));

// 2
const out = await esbuild.build({ stdin: { contents: `export * from "./universal/i18n/i18n.ts";`, resolveDir: root }, bundle: true, write: false, format: "esm", platform: "node", plugins: [{ name: "o", setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: "o", namespace: "o" })); b.onLoad({ filter: /.*/, namespace: "o" }, () => ({ contents: "export const getLanguage = () => 'en'" })); } }] });
const tmp = path.join(root, "node_modules", ".cache", `i18n-${process.pid}.mjs`); fs.mkdirSync(path.dirname(tmp), { recursive: true }); fs.writeFileSync(tmp, out.outputFiles[0].text);
const { t, tHtml, setLanguage } = await import(pathToFileURL(tmp).href); fs.rmSync(tmp);
if (setLanguage("zh-tw") !== "zh-tw") throw new Error("zh-tw is not registered");
const sample = ["Ω1", "Ω22", "Ω3", "Ω4", "Ω5", "Ω6"], fill = (s, key) => s.replace(/\{(\d)\}/g, (h, i) => (new RegExp(`[a-z]\\{${i}\\}`).test(key) ? "s" : sample[i]));
report("filled-in texts come out as translated", Object.entries(zh).filter(([k]) => /\p{L}{2}/u.test(k.replace(/\{\d\}/g, ""))).filter(([k, v]) => { const got = t(fill(k, k)), want = fill(v, k); return got.trim() !== want.trim(); }).map(([k, v]) => `${k}  →  ${t(fill(k, k))}  (expected ${fill(v, k)})`));

// 3
const SKIP = /[\\/](node_modules|\.git|docs|test|tests|tools|chem|spec|tlc|render|i18n)([\\/]|$)/, files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (SKIP.test(p.slice(root.length)) || e.name.startsWith(".")) continue; if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name)) files.push(p); } })(root);
/** Possible texts of an expression; Ω stands for a value that is only known at run time. */
const forms = (n) => {
  if (ts.isParenthesizedExpression(n)) return forms(n.expression);
  if (ts.isStringLiteralLike(n)) return [n.text];
  if (ts.isConditionalExpression(n)) return [...forms(n.whenTrue), ...forms(n.whenFalse)];
  if (ts.isBinaryExpression(n)) { const op = n.operatorToken.kind; if (op === ts.SyntaxKind.PlusToken) { const b = forms(n.right); return forms(n.left).flatMap((x) => b.map((y) => x + y)).slice(0, 64); } if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) return [...forms(n.left), ...forms(n.right)]; }
  if (ts.isTemplateExpression(n)) return n.templateSpans.reduce((l, s) => { const v = forms(s.expression); return l.flatMap((x) => v.map((y) => x + y + s.literal.text)).slice(0, 64); }, [n.head.text]);
  if (ts.isObjectLiteralExpression(n)) return n.properties.flatMap((p) => (ts.isPropertyAssignment(p) ? forms(p.initializer) : []));
  return ["Ω"];
};
const left = new Map(); let seen = 0;
for (const f of files) {
  const sf = ts.createSourceFile(f, wrapTexts(fs.readFileSync(f, "utf8"), f, "x"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  (function visit(n) {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^__[toh]$/.test(n.expression.text)) for (const s of forms(n.arguments[0])) {
      const words = s.replace(/<[^>]*>|Ω/g, " "); if (!/[A-Za-z]{3}/.test(words)) continue; seen++;
      const show = (x) => (n.expression.text === "__h" ? tHtml(x) : t(x)), got = show(s) + show(s.replace(/Ω/g, "7"));
      if (!/\p{Script=Han}/u.test(got) && !same.has(s.trim()) && !not.has(s.trim())) left.set(s, path.basename(f));
    }
    ts.forEachChild(n, visit);
  })(sf);
}
report(`${seen} displayed literals come out in Chinese (names, units and formats are listed in tools/zh-tw-same.json)`, [...left].map(([s, f]) => `${f}: ${s}`));

// 4
const big5 = new Set(), dec = new TextDecoder("big5"); for (const c of "苷肽") big5.add(c); // used in Taiwan, not in Big5
for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x40; b <= 0xfe; b++) if (b < 0x7f || b > 0xa0) for (const c of dec.decode(new Uint8Array([a, b]))) big5.add(c);
const TERMS = /软|軟件|信息|文件夾|視頻|打印|默認|菜單|鼠標|屏幕|網絡|服務器|數據庫|粘貼|剪貼板|設置|加載|保存為|登錄|溶液瓶|底物料|起始原料|插件|光標|撤銷|導出|導入|搜索|激活|博客|用戶|界面|圖標|鏈接|(?<!安全)程序|(?<!標準)添加(?![劑量濃])|創建|刪掉|質量分數|您|后處理/;
const ket = json("ketcher-lang/zh-TW.json"), flat = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (typeof v === "object" && v ? flat(v, `${p}${k}.`) : [[p + k, String(v)]]));
const values = [...Object.entries(zh), ...flat(ket)];
report("Traditional characters only", values.filter(([, v]) => [...v].some((c) => /\p{Script=Han}/u.test(c) && !big5.has(c))).map(([k, v]) => `${v}  [${[...v].filter((c) => /\p{Script=Han}/u.test(c) && !big5.has(c)).join("")}]`));
report("Taiwan terms", values.filter(([, v]) => TERMS.test(v)).map(([, v]) => `${TERMS.exec(v)[0]}: ${v}`));

// 5
const zhCn = new Map(flat(json("ketcher-lang/zh.json"))), mine = new Map(flat(ket)), vars = (s) => (s.match(/\{\{\s*\w+\s*\}\}/g) ?? []).map((x) => x.replace(/\s/g, "")).sort().join();
report(`Ketcher: ${mine.size} texts, nothing missing against the official Chinese file`, [...zhCn.keys()].filter((k) => !mine.has(k)));
report("Ketcher placeholders", [...mine].filter(([k, v]) => zhCn.has(k) && vars(v) !== vars(zhCn.get(k))).map(([k, v]) => `${k}: ${v}`));
console.log(bad ? `\n${bad} finding(s)` : "\nzh-TW: everything passed"); process.exit(bad ? 1 : 0);
