// "Import Bruker 1D NMR" and "Insert original spectrum": choosing files on this computer. They are read, copied and never changed.
import { Modal, Notice, Setting, setIcon } from "obsidian";
import type UniPlugin from "../universal/plugin/main";
import { mediaFolderFor } from "../universal/plugin/eln";
import { saveBinary } from "../universal/plugin/labbook";
import { ensureFolder } from "../universal/plugin/photocode";
import { isoDate } from "../universal/plugin/dates";
import { sha256 } from "../universal/chem/timestamp";
import { LocalSource, baseName, type FileSource } from "../universal/spec/source";
import { listDatasets, loadProcessed, packOriginal, packedName, type Found } from "./bruker";
import { fromYaml, metaFromFacts, nucleusLabel } from "./model";
import { blockText, codeOf, failed, inNote, insertText, mayWrite, type Target } from "./note";

const folderOf = (plugin: UniPlugin, t: Target) => mediaFolderFor(t.file, plugin.settings.elnMediaFolder);
const cleanName = (s: string) => s.replace(/[\\/:*?"<>|#^[\]]/g, "-");

export class ImportModal extends Modal {
  private src: FileSource | null = null;
  private found: Found[] = [];
  private chosen = new Set<Found>();
  private batch = ""; private sample = ""; private fid = true; private busy = false;
  private list!: HTMLElement; private go!: HTMLButtonElement;
  constructor(private plugin: UniPlugin, private target: Target) { super(plugin.app); }
  onOpen() { void this.build(); }
  private async build() {
    this.modalEl.addClass("nl-modal");
    this.titleEl.setText("Import Bruker 1D NMR");
    const c = this.contentEl;
    c.createEl("p", { cls: "nl-lead", text: "Choose a TopSpin data set, one EXPNO, or a folder with several of them. The files are only read, and nothing leaves this computer. A copy of the originals is kept with your note." });
    const pick = c.createEl("button", { cls: "nl-pick" });
    setIcon(pick.createSpan({ cls: "nl-pick-icon" }), "folder-open");
    const tx = pick.createSpan(); tx.createSpan({ cls: "nl-pick-title", text: "Choose a folder…" }); tx.createSpan({ cls: "nl-pick-note", text: "It must contain acqus and pdata/1/1r." });
    pick.onclick = () => {
      const inp = createEl("input", { type: "file", cls: "nl-file", attr: { webkitdirectory: "", multiple: "" } });
      this.contentEl.querySelectorAll(".nl-file").forEach((e) => e.remove()); c.appendChild(inp);
      inp.onchange = () => { const f = Array.from(inp.files ?? []); if (f.length) void this.read(new LocalSource(f)); };
      inp.click();
    };
    this.list = c.createDiv({ cls: "nl-found" });
    const own = c.createDiv();
    this.batch = await codeOf(this.plugin, this.target.file);
    new Setting(own).setName("Batch").setDesc("Shown with every spectrum and part of the file name. Taken from the experiment table when there is one.").addText((t) => t.setPlaceholder("EXP-001-B1").setValue(this.batch).onChange((v) => { this.batch = v.trim(); }));
    new Setting(own).setName("Sample").setDesc("For example crude product, fraction 3, or recrystallised.").addText((t) => t.onChange((v) => { this.sample = v.trim(); }));
    new Setting(own).setName("Keep the FID too").setDesc("The raw measurement stays with the processed spectrum, so that it can be processed again in TopSpin.").addToggle((t) => t.setValue(true).onChange((v) => { this.fid = v; }));
    const row = c.createDiv({ cls: "modal-button-container" });
    row.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    this.go = row.createEl("button", { cls: "mod-cta", text: "Import" });
    this.go.onclick = () => { void this.run(); };
    this.show();
  }
  private async read(src: LocalSource) {
    this.list.empty(); this.list.createDiv({ cls: "nl-empty", text: "Reading the folder…" });
    try { this.src = src; this.found = await listDatasets(src); } catch (e) { this.found = []; failed("Could not read this folder", e); }
    const ready = this.found.filter((f) => f.state === "ready");
    this.chosen = new Set(ready.length <= 6 ? ready : ready.slice(0, 1));
    this.show();
  }
  private show() {
    this.list.empty(); this.go.disabled = this.busy || !this.chosen.size;
    if (!this.src) return;
    if (!this.found.length) { this.list.createDiv({ cls: "nl-empty", text: "No Bruker data here. Choose the folder that has the numbered experiments (EXPNO) in it." }); return; }
    for (const f of this.found) {
      const row = this.list.createEl("label", { cls: "nl-row" + (f.state === "ready" ? "" : " is-off") });
      const box = row.createEl("input", { type: "checkbox" }); box.checked = this.chosen.has(f); box.disabled = f.state !== "ready";
      box.onchange = () => { if (box.checked) this.chosen.add(f); else this.chosen.delete(f); this.go.disabled = !this.chosen.size; };
      const tx = row.createDiv({ cls: "nl-row-text" }), x = f.facts;
      tx.createDiv({ cls: "nl-row-title", text: [nucleusLabel(x.nucleus), x.frequency ? `${x.frequency.toFixed(2)} MHz` : "", x.solvent ?? ""].filter(Boolean).join(" · ") || baseName(f.dir) });
      tx.createDiv({ cls: "nl-row-note", text: [x.dataset ?? "", `EXPNO ${x.expno ?? baseName(f.dir)}`, x.procno === undefined ? "" : `PROCNO ${x.procno}`, x.title ?? ""].filter(Boolean).join(" · ") });
      const why = f.state === "2d" ? "2D data cannot be read. Insert the plot from TopSpin instead." : f.state === "unprocessed" ? "Only the FID is there. Process it in TopSpin first (1r is missing)." : f.state === "broken" ? "Cannot be read safely" : "";
      if (why) tx.createDiv({ cls: "nl-row-why", text: why });
      if (f.reason) tx.createDiv({ cls: "nl-row-why", text: f.reason });
    }
  }
  private async run() {
    if (this.busy || !this.src || !this.chosen.size) return;
    this.busy = true; this.go.disabled = true;
    try {
      if (!(await mayWrite(this.app, this.target))) return;
      const dir = folderOf(this.plugin, this.target), parts: string[] = [], today = isoDate();
      if (dir) await ensureFolder(this.app, dir);
      for (const f of this.found) {
        if (!this.chosen.has(f)) continue;
        const d = await loadProcessed(this.src, f.dir, f.pdata), zip = await packOriginal(this.src, f, this.fid);
        const kept = await saveBinary(this.app, dir, packedName(f, this.batch), new Blob([zip as Uint8Array<ArrayBuffer>], { type: "application/zip" }));
        const r = fromYaml({ file: kept.name, batch: this.batch, sample: this.sample, ...metaFromFacts(d.facts), sha256: d.hash, imported: today });
        r.manual = (["batch", "sample"] as const).filter((k) => r.meta[k]);
        parts.push(blockText(r, d));
      }
      await insertText(this.app, this.target, parts.join("\n\n"));
      new Notice(`Imported ${parts.length} NMR spectra`);
      this.close();
    } catch (e) { failed("Could not import the spectrum", e); }
    finally { this.busy = false; if (this.go) this.go.disabled = !this.chosen.size; }
  }
  onClose() { this.contentEl.empty(); }
}

/** What the file really is, by its first bytes. */
export function pictureKind(b: Uint8Array): "pdf" | "png" | "svg" | null {
  const head = new TextDecoder("latin1").decode(b.subarray(0, 4096));
  if (head.startsWith("%PDF-")) return "pdf";
  if (b[0] === 0x89 && head.slice(1, 4) === "PNG") return "png";
  return /<svg[\s>]/i.test(head) ? "svg" : null;
}

/** Plots made by TopSpin (or another program) go into the note as they are. */
export class FigureModal extends Modal {
  private files: File[] = [];
  private from = "topspin"; private caption = ""; private batch = "";
  constructor(private plugin: UniPlugin, private target: Target) { super(plugin.app); }
  onOpen() { void this.build(); }
  private async build() {
    this.modalEl.addClass("nl-modal");
    this.titleEl.setText("Insert original spectrum (PDF, PNG, SVG)");
    const c = this.contentEl;
    c.createEl("p", { cls: "nl-lead", text: "The file is copied next to your note without any change. It is not redrawn." });
    const pick = c.createEl("button", { cls: "nl-pick" });
    setIcon(pick.createSpan({ cls: "nl-pick-icon" }), "file-image");
    const tx = pick.createSpan(), title = tx.createSpan({ cls: "nl-pick-title", text: "Choose files…" }); tx.createSpan({ cls: "nl-pick-note", text: "PDF, PNG or SVG as exported by TopSpin" });
    pick.onclick = () => {
      this.contentEl.querySelectorAll(".nl-file").forEach((e) => e.remove());
      const inp = c.createEl("input", { type: "file", cls: "nl-file", attr: { accept: ".pdf,.png,.svg", multiple: "" } });
      inp.onchange = () => { this.files = Array.from(inp.files ?? []); title.textContent = this.files.map((f) => f.name).join(", ") || "Choose files…"; go.disabled = !this.files.length; };
      inp.click();
    };
    this.batch = await codeOf(this.plugin, this.target.file);
    new Setting(c).setName("Made with").setDesc("Written below the picture as your statement. ChemEdit cannot check it.").addDropdown((d) => d.addOptions({ topspin: "TopSpin (original plot)", other: "Another program" }).setValue(this.from).onChange((v) => { this.from = v; }));
    new Setting(c).setName("Batch").addText((t) => t.setValue(this.batch).onChange((v) => { this.batch = v.trim(); }));
    new Setting(c).setName("Caption").setDesc("For example ¹H NMR, CDCl₃, EXPNO 10.").addText((t) => t.onChange((v) => { this.caption = v.trim(); }));
    const row = c.createDiv({ cls: "modal-button-container" });
    row.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    const go = row.createEl("button", { cls: "mod-cta", text: "Insert" }); go.disabled = true;
    go.onclick = () => { go.disabled = true; void this.run().finally(() => { go.disabled = false; }); };
  }
  private async run() {
    try {
      if (!(await mayWrite(this.app, this.target))) return;
      const dir = folderOf(this.plugin, this.target), parts: string[] = [];
      const read = await Promise.all(this.files.map(async (f) => ({ f, data: new Uint8Array(await f.arrayBuffer()) })));
      for (const { f, data } of read) if (pictureKind(data) !== f.name.toLowerCase().split(".").pop()) { new Notice(`${f.name} is not a real PDF, PNG or SVG file. Nothing was inserted.`, 10000); return; }
      if (dir) await ensureFolder(this.app, dir);
      for (const { f, data } of read) {
        const kept = await saveBinary(this.app, dir, cleanName([this.batch, f.name].filter(Boolean).join("_")), new Blob([data as Uint8Array<ArrayBuffer>]));
        const made = this.from === "topspin" ? inNote("TopSpin 匯出原圖（使用者標示）", "Original TopSpin plot (stated by the user)") : inNote("其他軟體匯出之圖檔（使用者標示）", "Plot from another program (stated by the user)");
        const line = [this.caption, this.batch && inNote(`批次 ${this.batch}`, `batch ${this.batch}`), made, inNote("檔案未修改", "file unchanged"), `SHA-256 ${(await sha256(data)).slice(0, 16)}…`, isoDate()].filter(Boolean).join(" · ");
        // SVG goes through the file block: an embedded .svg could be taken for a structure drawing
        parts.push((kept.extension.toLowerCase() === "png" ? `![[${kept.name}]]` : "```chem-attach\nfile: " + kept.name + "\n```") + `\n*${line.replace(/\*/g, "")}*`);
      }
      await insertText(this.app, this.target, parts.join("\n\n"));
      new Notice(`Inserted ${parts.length} files`);
      this.close();
    } catch (e) { failed("Could not insert the file", e); }
  }
  onClose() { this.contentEl.empty(); }
}
