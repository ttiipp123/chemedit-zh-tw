// npm test: bundles each *.test.ts with a stand-in for the "obsidian" module and runs them next to each other.
import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, ".."), out = path.join(root, "node_modules", ".cache", "tests"), only = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const run = (cmd) => new Promise((ok) => { const p = spawn(process.execPath, cmd, { cwd: root }); let s = ""; p.stdout.on("data", (d) => (s += d)); p.stderr.on("data", (d) => (s += d)); p.on("close", (c) => { process.stdout.write(s); ok(c === 0); }); });
const tests = fs.readdirSync(here).filter((f) => f.endsWith(".test.ts") && (!only || f.includes(only)));
const res = await Promise.all([...tests.map(async (f) => {
  const file = path.join(out, f.replace(/\.ts$/, ".cjs"));
  await esbuild.build({ entryPoints: [path.join(here, f)], bundle: true, platform: "node", format: "cjs", outfile: file, logLevel: "error", alias: { obsidian: path.join(here, "obsidian-stub.mjs") }, banner: { js: "globalThis.window ??= globalThis; globalThis.activeDocument ??= {};" }, external: ["electron"] });
  return run([file]);
}), ...(only ? [] : [run([path.join(root, "tools", "zh-tw-audit.mjs")])])]);
if (res.every(Boolean)) console.log("All tests passed"); else { console.error("There are failed tests"); process.exit(1); }
