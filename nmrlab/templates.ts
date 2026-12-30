// The menu of the research templates. The texts themselves are in notetexts.ts.
import { Editor, MarkdownView, Modal, Notice, Setting, TFile, normalizePath, setIcon } from "obsidian";
import { isoDate } from "../universal/plugin/dates";
import type UniPlugin from "../universal/plugin/main";
import { codeOf, failed, insertText, mayWrite } from "./note";
import { newNote, noteBody, type NoteKind } from "./notetexts";

const CARDS: Array<{ kind: NoteKind; icon: string; title: string; text: string; folder: string; name: string }> = [
  { kind: "experiment", icon: "flask-conical", title: "Experiment", text: "One charge table on top, steps below it, then the actual record, TLC and NMR of the batch, and the evidence.", folder: "", name: "" },
  { kind: "nmr", icon: "activity", title: "NMR spectra", text: "Several spectra in one note, each with its own heading, EXPNO and observations.", folder: "NMR", name: "NMR" },
  { kind: "literature", icon: "book-open", title: "Literature", text: "Reported conditions and data with page numbers, kept apart from your own conclusions.", folder: "Literature", name: "LIT" },
  { kind: "batch", icon: "layers", title: "Batch", text: "Experiments of one batch side by side, with their TLC, NMR and comparison.", folder: "Batches", name: "BATCH" },
];

export class TemplateModal extends Modal {
  private here = false;
  constructor(private plugin: UniPlugin, private view: MarkdownView | null) { super(plugin.app); }
  onOpen() {
    this.modalEl.addClass("nl-modal");
    this.titleEl.setText("Research templates");
    const c = this.contentEl, file = this.view?.file ?? null;
    if (this.view && file) new Setting(c).setName("Insert at the cursor of the open note").setDesc("Off: a new note is made.").addToggle((t) => t.setValue(false).onChange((v) => { this.here = v; }));
    for (const k of CARDS) {
      const b = c.createEl("button", { cls: "nl-pick" });
      setIcon(b.createSpan({ cls: "nl-pick-icon" }), k.icon);
      const tx = b.createSpan(); tx.createSpan({ cls: "nl-pick-title", text: k.title }); tx.createSpan({ cls: "nl-pick-note", text: k.text });
      b.onclick = () => { this.close(); void (this.here && this.view && file ? this.insert(k.kind, this.view.editor, file) : this.create(k)); };
    }
    c.createEl("p", { cls: "setting-item-description", text: "Templates are in Traditional Chinese. Nothing is filled in for you except the date and the code." });
  }
  private async insert(kind: NoteKind, editor: Editor, file: TFile) {
    try {
      const code = await codeOf(this.plugin, file);
      if (kind === "experiment" && code) { new Notice("This note already has a charge table. Make a new note for another experiment.", 8000); return; }
      if (await mayWrite(this.app, { editor, file })) await insertText(this.app, { editor, file }, noteBody(kind, code || (kind === "experiment" ? file.basename : "")));
    } catch (e) { failed("Could not insert the template", e); }
  }
  private async create(k: (typeof CARDS)[number]) {
    try {
      if (k.kind === "experiment") { this.plugin.newExperiment(undefined, undefined, "research"); return; }
      const dir = normalizePath([this.plugin.settings.elnFolder, k.folder].filter(Boolean).join("/")), at = (n: number) => normalizePath(`${dir}/${k.name}-${isoDate()}${n > 1 ? `-${n}` : ""}.md`);
      for (const p of dir.split("/").map((_, i, a) => a.slice(0, i + 1).join("/"))) if (!this.app.vault.getAbstractFileByPath(p)) await this.app.vault.createFolder(p).catch(() => {});
      let n = 1; while (this.app.vault.getAbstractFileByPath(at(n))) n++;
      const path = at(n), f = await this.app.vault.create(path, newNote(k.kind, path.split("/").pop()!.replace(/\.md$/, "")));
      await this.app.workspace.getLeaf(false).openFile(f);
      new Notice(`Created ${f.basename}`);
    } catch (e) { failed("Could not make the note", e); }
  }
  onClose() { this.contentEl.empty(); }
}
