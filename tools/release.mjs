// Puts the release together:  npm ci && npm run build && npm run release   → dist/chemedit-zh-tw-<version>/ and a .zip of it.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), m = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")), p = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
if (m.version !== p.version || !JSON.parse(fs.readFileSync(path.join(root, "versions.json"), "utf8"))[m.version]) throw new Error("manifest.json, package.json and versions.json must have the same version");
const main = fs.readFileSync(path.join(root, "main.js"), "utf8");
if (!main.includes("nmr-lab") || /^\/\/# sourceMappingURL=data:/m.test(main.slice(-4e6))) throw new Error("main.js is not a production build of this edition. Run npm run build first");
const name = `${m.id}-${m.version}`, dist = path.join(root, "dist"), dir = path.join(dist, name);
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
const files = ["main.js", "manifest.json", "styles.css", "README.md", "LICENSE", "CHANGELOG.md", "THIRD-PARTY.md"];
// text files with LF, so that the checksums are the same on every system
for (const f of files) fs.writeFileSync(path.join(dir, f), fs.readFileSync(path.join(root, f), "utf8").replace(/\r\n/g, "\n"));
fs.writeFileSync(path.join(dir, "SHA256SUMS.txt"), files.map((f) => `${createHash("sha256").update(fs.readFileSync(path.join(dir, f))).digest("hex")}  ${f}`).join("\n") + "\n");
const b = await esbuild.build({ stdin: { contents: `export { writeZip } from "./universal/chem/elnfile.ts";`, resolveDir: root }, bundle: true, write: false, format: "esm", platform: "node" });
const { writeZip } = await import("data:text/javascript;base64," + Buffer.from(b.outputFiles[0].contents).toString("base64"));
const zip = await writeZip([...files, "SHA256SUMS.txt"].map((f) => ({ path: `${m.id}/${f}`, data: new Uint8Array(fs.readFileSync(path.join(dir, f))) })), new Date(2026, 0, 1));
fs.writeFileSync(path.join(dist, `${name}.zip`), zip);
console.log(fs.readFileSync(path.join(dir, "SHA256SUMS.txt"), "utf8") + `${path.join("dist", name + ".zip")}  ${(zip.length / 1e6).toFixed(1)} MB`);
