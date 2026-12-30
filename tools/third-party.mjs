// Writes THIRD-PARTY.md: every package that is inside main.js, with its licence text.   npm run build && node tools/third-party.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dirs = new Set([...fs.readFileSync(path.join(root, "main.js"), "utf8").matchAll(/^\s*(?:\/\/ |\/\*! ?|")(?:[\w-]+:)?((?:node_modules\/(?:@[\w.-]+\/)?[\w.-]+\/)+)/gm)].map((m) => m[1].replace(/\/$/, "")));
const list = [...dirs].flatMap((d) => { try { const p = JSON.parse(fs.readFileSync(path.join(root, d, "package.json"), "utf8")); const f = fs.readdirSync(path.join(root, d)).filter((x) => /^(licen[sc]e|copying|notice)/i.test(x) && fs.statSync(path.join(root, d, x)).isFile()); return [{ name: p.name, version: p.version, licence: typeof p.license === "string" ? p.license : p.license?.type ?? p.licenses?.map((l) => l.type).join(" / ") ?? "see text", url: String(p.repository?.url ?? p.repository ?? p.homepage ?? "").replace(/^git\+/, "").replace(/\.git$/, ""), text: f.map((x) => fs.readFileSync(path.join(root, d, x), "utf8").replace(/\r\n/g, "\n").trim()).join("\n\n") }]; } catch { return []; } }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
for (let i = list.length - 1; i > 0; i--) if (list[i].name === list[i - 1].name && list[i].version === list[i - 1].version) list.splice(i, 1);
const texts = new Map(); for (const p of list) if (p.text) texts.set(p.text, [...(texts.get(p.text) ?? []), `${p.name} ${p.version}`]);
const none = list.filter((p) => !p.text);
fs.writeFileSync(path.join(root, "THIRD-PARTY.md"), `# 第三方元件與授權（Third-party notices）

本外掛以 GPL-3.0-or-later 發布，衍生自 Ruzal Sitdikov 的 [ChemEdit](https://github.com/ruzx/obsidian-chemedit)（© 2026 Ruzal Sitdikov，GPL-3.0-or-later，見 LICENSE）。

- \`ketcher-lang/zh.json\`：Ketcher 3.21.0 官方簡體中文介面文字，EPAM Systems，Apache-2.0。\`ketcher-lang/zh-TW.json\` 依其英文字串另行撰寫。
- \`universal/chem/idcode.ts\`：依 OpenChemLib（BSD-3-Clause）撰寫，聲明見該檔。

下表是打包在 \`main.js\` 內的 ${list.length} 個套件，由 \`tools/third-party.mjs\` 產生。

| 套件 | 版本 | 授權 | 來源 |
| --- | --- | --- | --- |
${list.map((p) => `| ${p.name} | ${p.version} | ${p.licence} | ${p.url} |`).join("\n")}
${none.length ? `\n以下套件的發行檔沒有附授權文字，授權名稱取自其 package.json：${none.map((p) => p.name).join("、")}。其中 Apache-2.0 全文見 https://www.apache.org/licenses/LICENSE-2.0 。\n` : ""}
## 授權全文

${[...texts].map(([t, who]) => `### ${who.join(", ")}\n\n\`\`\`\`text\n${t}\n\`\`\`\``).join("\n\n")}
`);
console.log(`${list.length} packages, ${texts.size} licence texts, without a text: ${none.map((p) => p.name + " (" + p.licence + ")").join(", ") || "none"}`);
console.log([...new Set(list.map((p) => p.licence))].join(" | "));
