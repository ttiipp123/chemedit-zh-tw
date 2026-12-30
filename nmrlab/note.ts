// Putting text into notes: where it may go, and the ```nmr-lab block itself.
import { App, Editor, Notice, TFile, stringifyYaml } from "obsidian";
import { blocksOf } from "../universal/chem/block";
import { allowed, openRanges } from "../universal/chem/elnlock";
import { lockedNotice } from "../universal/plugin/elnguard";
import { insertIntoNote } from "../universal/plugin/labbook";
import { hasExperiment, readEln } from "../universal/plugin/eln";
import type UniPlugin from "../universal/plugin/main";
import { currentLanguage } from "../universal/i18n/i18n";
import { toYaml, type NmrRecord } from "./model";

export const BLOCK = "nmr-lab";
/** Text that is written into a note (not only shown): Chinese in the Chinese edition, English otherwise. */
export const inNote = (zh: string, en: string) => (currentLanguage() === "zh-tw" ? zh : en);
export const blockBody = (r: NmrRecord, data?: { x: Float64Array; y: Float64Array }) => stringifyYaml(toYaml(r, data)).trimEnd();
export const blockText = (r: NmrRecord, data?: { x: Float64Array; y: Float64Array }) => "```" + BLOCK + "\n" + blockBody(r, data) + "\n```";

/** Adds text at the end of a "### NMR" part inside the analytical data, or null when the note has none. */
export function underNmr(note: string, text: string): string | null {
  const L = note.split("\n"), fences = blocksOf(note), inCode = (i: number) => fences.some((b) => i >= b.start && i <= b.end), level = (i: number) => (inCode(i) ? 0 : /^(#{1,6})\s/.exec(L[i])?.[1].length ?? 0);
  const top = L.findIndex((l, i) => level(i) > 0 && level(i) < 3 && /analytic|characteri[sz]ation/i.test(l)); if (top < 0) return null;
  let at = -1; for (let i = top + 1; i < L.length && !(level(i) > 0 && level(i) <= level(top)); i++) if (level(i) > 0 && /^#+\s*NMR\b/i.test(L[i])) { at = i; break; }
  if (at < 0) return null;
  let end = at + 1; while (end < L.length && !(level(end) > 0 && level(end) <= level(at))) end++;
  while (end > at + 1 && !L[end - 1].trim()) end--;
  return [...L.slice(0, end), "", ...text.split("\n"), "", ...L.slice(end).join("\n").replace(/^\s*\n/, "").split("\n")].join("\n");
}

/** Where a new piece of text goes: at the cursor of an open editor, or into the analytical section of a note. */
export type Target = { editor: Editor; file: TFile } | { file: TFile };

/** False (with a message) when this place belongs to a locked experiment. */
export async function mayWrite(app: App, t: Target): Promise<boolean> {
  const txt = "editor" in t ? t.editor.getValue() : await app.vault.read(t.file), open = openRanges(txt);
  if (!open || !("editor" in t)) return true; // the analytical section stays open in locked notes
  const at = t.editor.posToOffset(t.editor.getCursor());
  if (allowed(open, at, at)) return true;
  lockedNotice();
  return false;
}
export async function insertText(app: App, t: Target, text: string) {
  if (!("editor" in t)) {
    let done = false; await app.vault.process(t.file, (now) => { const out = underNmr(now, text); done = out !== null; return out ?? now; });
    if (!done) await insertIntoNote(app, t.file, text, "analytical");
    return;
  }
  const ed = t.editor, cur = ed.getCursor(), inside = blocksOf(ed.getValue()).find((b) => cur.line >= b.start && cur.line <= b.end);
  if (inside) { // never into the middle of another block
    const line = Math.min(inside.end, ed.lastLine()), at = { line, ch: ed.getLine(line).length };
    ed.replaceRange(`\n\n${text}\n`, at); ed.setCursor({ line: Math.min(ed.lastLine(), line + text.split("\n").length + 2), ch: 0 });
    return;
  }
  const before = ed.getLine(cur.line).slice(0, cur.ch).trim() ? "\n\n" : cur.line > 0 && ed.getLine(cur.line - 1).trim() ? "\n" : "", all = `${before}${text}\n`;
  ed.replaceRange(all, cur); ed.setCursor({ line: Math.min(ed.lastLine(), cur.line + all.split("\n").length - 1), ch: 0 });
}
/** Code of the experiment table in this note, as a proposal for the batch. */
export async function codeOf(plugin: UniPlugin, file: TFile): Promise<string> {
  if (!hasExperiment(plugin.app, file)) return "";
  try { const d = await readEln(plugin.app, file); return typeof d?.code === "string" || typeof d?.code === "number" ? String(d.code) : ""; } catch { return ""; }
}
/** Structures of the experiment table, to link signals to. */
export async function structuresOf(plugin: UniPlugin, file: TFile): Promise<Array<{ name: string; smiles: string }>> {
  if (!hasExperiment(plugin.app, file)) return [];
  try {
    const d = await readEln(plugin.app, file);
    return [...(d?.products ?? []), ...(d?.reactants ?? [])].flatMap((c) => (typeof c.smiles === "string" && c.smiles.trim() ? [{ name: String(c.name ?? c.smiles), smiles: c.smiles.trim() }] : []));
  } catch { return []; }
}
export const failed = (what: string, e: unknown) => { console.error("ChemEdit nmr-lab", e); new Notice(`${what}: ${e instanceof Error ? e.message : String(e)}`, 10000); };
