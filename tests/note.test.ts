// Notes: templates, sections, the lock, blocks, and the languages. Run by tests/run.mjs.
import { parseYaml } from "obsidian";
import { SECTIONS, insertInSection } from "../universal/plugin/labbook";
import { allowed, openRanges, reseal, sealOf, sealState } from "../universal/chem/elnlock";
import { blocksOf } from "../universal/chem/block";
import { experimentTemplate, parseElnYaml } from "../universal/plugin/eln";
import { LANGUAGES } from "../universal/i18n/languages";
import { languageChoices, setLanguage, t } from "../universal/i18n/i18n";
import { experimentNote, newNote, noteBody } from "../nmrlab/notetexts";
import { blockText, underNmr } from "../nmrlab/note";
import { fromYaml, toYaml } from "../nmrlab/model";
import { inWords } from "../examples";
import { readFileSync } from "node:fs";
import { explainEln } from "../universal/chem/explain";
import { calculateEln } from "../universal/chem/eln";

const toYamlText = (x: object) => JSON.stringify({ code: "A", reactants: [{ name: "A", smiles: "CCO", is_limiting: true, ...x }, { name: "B", smiles: "CC(=O)O", eq: 1.2, purity: 98 }, { name: "S", role: "solvent", volume: 5 }], products: [{ name: "P", smiles: "CCOC(C)=O", mass_isolated: 5, purity: 97 }] });

let bad = 0, n = 0;
const ok = (name: string, v: boolean, extra: unknown = "") => { n++; if (!v) { bad++; console.error("FAIL", name, extra); } };

// ---- templates
const data = { reactants: [{ name: "4-溴苯甲醚", smiles: "COc1ccc(Br)cc1", eq: 1, is_limiting: true }], products: [{ name: "產物", smiles: "COc1ccc(-c2ccccc2)cc1" }] };
const note = experimentNote("EXP-001", "2026-12-30", data as never), eln = blocksOf(note).filter((b) => /^`+eln/.test(b.open));
ok("exactly one charge table", eln.length === 1);
ok("the table can be read back", parseElnYaml(eln[0].body).code === "EXP-001" && parseElnYaml(eln[0].body).reactants?.[0].name === "4-溴苯甲醚");
const at = (s: string) => note.indexOf(s);
ok("order: table, steps, actual record, TLC, NMR, evidence, conclusion", [at("```eln"), at("## 實驗步驟"), at("## 實際紀錄"), at("### TLC"), at("### NMR"), at("### 訊號歸屬、證據與限制"), at("## 結論")].every((x, i, a) => x > 0 && (!i || x > a[i - 1])));
ok("nothing is filled in: no frequency, no δ, no yield", !/\d+ ?MHz|δ \d|\d ?%/.test(note));
for (const [k, word] of [["experimental", "實驗步驟"], ["workup", "後處理與純化"], ["analytical", "分析數據"], ["conclusion", "結論"]] as const) {
  const out = insertInSection("§here", k)(note), before = out.slice(0, out.indexOf("§here")), head = [...before.matchAll(/^## (.*)$/gm)].pop()![1];
  ok(`"${k}" goes under ${word}, no new heading`, head.startsWith(word) && (out.match(/^## /gm) ?? []).length === (note.match(/^## /gm) ?? []).length, head);
}
ok("headings of older notes still match", SECTIONS.experimental.re.test("## Procedure") && SECTIONS.workup.re.test("## Work-up/Purification") && SECTIONS.analytical.re.test("### Characterisation") && SECTIONS.remarks.re.test("## Aim") && !SECTIONS.experimental.re.test("## My Procedure"));
for (const k of ["nmr", "literature", "batch"] as const) ok(`template ${k}`, newNote(k, "X-1").startsWith("---\ntags: [") && noteBody(k, "X-1").includes("## "));
for (const k of ["simple", "classic", "electro", "legacy"] as const) ok(`original template ${k} is still there`, experimentTemplate("A-1", "2026-01-01", { reactants: [], products: [] }, ["TLC"], k).includes("```eln"));

// ---- lock
const locked = note.replace("status: Planned\nreactants", "status: Completed\nlocked: true\nreactants"), open = openRanges(locked);
ok("lock found", !!open && locked !== note);
const spot = (s: string) => locked.indexOf(s) + s.length;
ok("locked: analysis and conclusion stay open, the record does not", !!open && allowed(open, spot("### NMR\n"), spot("### NMR\n")) && allowed(open, spot("## 結論（Conclusion）\n"), spot("## 結論（Conclusion）\n")) && !allowed(open, spot("## 實際紀錄（Actual record）\n"), spot("## 實際紀錄（Actual record）\n")));
const sealed = reseal(locked, note), rec = fromYaml({ file: "EXP-001_ds_10_1.bruker.zip", batch: "EXP-001", nucleus: "1H", solvent: "CDCl3", signals: [{ id: "S1", shift: 3.8, from: 3.9, to: 3.7, mult: "s", nH: 3, assign: "OCH₃: 見 [[EXP-002]] #1", origin: "manual" }], future: 1 });
const withNmr = underNmr(sealed, blockText(rec))!;
ok("NMR is added below its heading, before the evidence", withNmr.indexOf("```nmr-lab") > withNmr.indexOf("### NMR") && withNmr.indexOf("```nmr-lab") < withNmr.indexOf("### 訊號歸屬"));
ok("adding NMR does not break the seal", sealState(sealed) === "ok" && sealState(withNmr) === "ok" && sealOf(sealed) === sealOf(withNmr));
ok("changing the locked record does", sealState(sealed.replace("觀察到的現象", "觀察")) === "changed");
ok("no NMR heading: null", underNmr("## Analytical Data\ntext", "x") === null && underNmr("no headings", "x") === null);
ok("a heading inside a code block is not a heading", underNmr("## Analytical Data\n```\n### NMR\n```\n", "x") === null);

// ---- the block survives YAML
const b = blocksOf(blockText(rec))[0], back = fromYaml(parseYaml(b.body) as Record<string, unknown>);
ok("block → YAML → record", JSON.stringify(toYaml(back)) === JSON.stringify(toYaml(rec)) && back.signals[0].assign === "OCH₃: 見 [[EXP-002]] #1" && back.rest.future === 1, b.body);

// ---- languages
ok("all languages are offered", ["auto", "en", "zh-tw", "zh", "es", "ja", "hi"].every((k) => k in languageChoices()) && languageChoices()["zh-tw"] === "繁體中文（台灣）");
for (const [ask, get] of [["zh-TW", "zh-tw"], ["zh_TW", "zh-tw"], ["zh-Hant", "zh-tw"], ["zh-Hant-HK", "zh-tw"], ["zh-HK", "zh-tw"], ["zh", "zh"], ["zh-CN", "zh"], ["en", "en"], ["en-GB", "en"], ["ja", "ja"], ["fr", "en"]]) ok(`Obsidian in ${ask}`, setLanguage("auto", ask) === get, setLanguage("auto", ask));
ok("the setting wins", setLanguage("en", "zh-TW") === "en" && t("Cancel") === "Cancel" && setLanguage("zh-tw", "en") === "zh-tw" && t("Cancel") === "取消");
ok("reason of the system after a known text", t("Could not show this file: ENOENT x") === "無法顯示此檔案：ENOENT x", t("Could not show this file: ENOENT x"));
ok("plural in front of another value", t("5 results · filtered").includes("s ·") === false, t("5 results · filtered"));
ok("data stays", t("CCO") === "CCO" && t("EXP-001") === "EXP-001" && t("δ 7.26 (s, 1H)") === "δ 7.26 (s, 1H)" && t("64-17-5") === "64-17-5");
setLanguage("zh"); ok("Simplified Chinese is untouched", t("Cancel") === LANGUAGES.zh.texts["Cancel"] && t("Cancel") === "取消"); setLanguage("ja"); ok("Japanese is untouched", t("Cancel") === LANGUAGES.ja.texts["Cancel"]);
ok("a new text without a Japanese translation stays English", t("Propose signals") === "Propose signals");

// ---- examples of the insert commands
const pcr = "```bio-eln\ntype: pcr\ntitle: Genotyping PCR\nreactions: 10\n\ncomponents:\n  - name: Forward Primer\n    stock: 10 uM\n  - name: Nuclease-Free Water\nsteps:\n  - text: \"Resuspend pelleted bacterial cells in 250 uL Buffer P1.\"\n    done: false\n```\n";
setLanguage("en"); ok("examples stay as they are in English", inWords(pcr) === pcr);
setLanguage("zh-tw"); const shown = inWords(pcr), read = parseYaml(shown.split("\n").slice(1, -2).join("\n"));
ok("example: type and numbers stay, the words are Chinese", read.type === "pcr" && read.reactions === 10 && read.title === "基因型鑑定 PCR" && read.components[0].stock === "10 uM" && read.steps[0].done === false, shown);
ok("the PCR table still finds the water by its name", read.components[1].name.toLowerCase().includes("water"));

// ---- printed record: every fixed heading and every rule of the calculation is translated
const said = [...readFileSync("universal/plugin/record.ts", "utf8").matchAll(/say\("([^"]+)"\)/g)].map((m) => m[1]).concat("Project", "Date", "Status", "Solvent", "Temperature", "Time", "Atmosphere", "Scale", "Concentration", "reactant", "reagent", "catalyst", "solvent", "yes", "no, too large");
setLanguage("zh-tw"); ok("printed record: headings", said.every((x) => /\p{Script=Han}/u.test(t(x))), said.filter((x) => !/\p{Script=Han}/u.test(t(x))));
const cases = [{ mass: 10, purity: 95, eq: 1 }, { mass: 10, eq: 2 }, { volume: 1, molarity: 1, eq: 1 }, { volume: 1, density: 0.8, purity: 90, eq: 2 }, { mmol: 1, eq: 1 }].map((x) => parseElnYaml(toYamlText(x)));
const rules = cases.flatMap((d) => explainEln(d, calculateEln(d))).flatMap((g) => [...g.steps.flatMap((x) => [x.what, x.rule])]).filter((x) => /[a-z]{4}/.test(x));
ok("printed record: rules", rules.length > 20 && rules.every((x) => /\p{Script=Han}/u.test(t(x))), [...new Set(rules.filter((x) => !/\p{Script=Han}/u.test(t(x))))]);

console.log(`notes and languages: ${n - bad} of ${n} checks passed`); if (bad) process.exit(1);
