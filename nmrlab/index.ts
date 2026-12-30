// Entry points of the native NMR part and the research templates.
import { MarkdownView, Notice, TFile } from "obsidian";
import type ChemEditPlugin from "../main";
import { NmrLabBlock } from "./block";
import { FigureModal, ImportModal } from "./importview";
import { TemplateModal } from "./templates";
import type { Target } from "./note";

const target = (plugin: ChemEditPlugin): Target | null => {
  const v = plugin.app.workspace.getActiveViewOfType(MarkdownView);
  if (v?.file) return v.getMode() === "source" ? { editor: v.editor, file: v.file } : { file: v.file };
  new Notice("Open a note first");
  return null;
};
export function importNmr(plugin: ChemEditPlugin, file?: TFile) { const t = file ? { file } : target(plugin); if (t) new ImportModal(plugin.uni, t).open(); }
export function insertFigure(plugin: ChemEditPlugin) { const t = target(plugin); if (t) new FigureModal(plugin.uni, t).open(); }
export function openTemplates(plugin: ChemEditPlugin) { const v = plugin.app.workspace.getActiveViewOfType(MarkdownView); new TemplateModal(plugin.uni, v?.file && v.getMode() === "source" ? v : null).open(); }

export function registerNmrLab(plugin: ChemEditPlugin) {
  plugin.registerMarkdownCodeBlockProcessor("nmr-lab", (src, el, ctx) => { ctx.addChild(new NmrLabBlock(plugin.uni, el, src, ctx)); });
  plugin.addCommand({ id: "nmr-import-bruker", name: "Import Bruker 1D NMR (read-only)", callback: () => importNmr(plugin) });
  plugin.addCommand({ id: "nmr-insert-original", name: "Insert original spectrum from TopSpin (PDF, PNG, SVG)", callback: () => insertFigure(plugin) });
  plugin.addCommand({ id: "research-templates", name: "Research templates: experiment, NMR, literature, batch", callback: () => openTemplates(plugin) });
}
