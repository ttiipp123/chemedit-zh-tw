// ```nmr-lab``` — a measured 1D spectrum in a note: zoom, pick peaks, integrate, assign. Every change goes into the block as readable text.
import { App, MarkdownPostProcessorContext, MarkdownRenderChild, MarkdownRenderer, Menu, Modal, Notice, Setting, TFile, setIcon } from "obsidian";
import type UniPlugin from "../universal/plugin/main";
import { parseAny } from "../universal/chem/index";
import { computeProperties } from "../universal/chem/props";
import { openRanges, allowed } from "../universal/chem/elnlock";
import { renderSVG } from "../universal/render/svg";
import { setSvg } from "../universal/render/dom";
import { changeBlock, changedNotice, insertAfterBlock, yamlRecord } from "../universal/plugin/blockopts";
import { lockedNotice } from "../universal/plugin/elnguard";
import { askConfirm } from "../universal/plugin/attachments";
import { SOURCE_URL } from "../about";
import { openPacked, type Loaded } from "./bruker";
import { KINDS, META, MULTS, addPeak, addRange, analyse, fromYaml, integrals, isProton, nucleusLabel, pointsCsv, propose, report, shiftText, signalsCsv, solventText, type Kind, type MetaKey, type NmrRecord, type Signal } from "./model";
import { PAD, clampView, fullView, plotSvg, ppmOf, type View } from "./plot";
import { KIND_TEXT, META_TEXT } from "./print";
import { blockBody, failed, inNote, structuresOf } from "./note";

type Mode = "view" | "peak" | "integral";
interface State { mode: Mode; view?: View; selected?: string; undo: string[] }
/** Zoom, tool and undo steps of a block; they outlive the redraw after each change of the note. */
const STATES = new Map<string, State>();
/** Parsed spectra, newest last. */
const LOADED = new Map<string, Promise<Loaded>>();
const HEIGHT = 330;
let count = 0;
/** 2.35×10⁵ */
const areaText = (v: number) => { const [a, e] = v.toExponential(2).split("e"); return `${a}×10${[...String(Number(e))].map((c) => (c === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(c)])).join("")}`; };


function load(app: App, f: TFile): Promise<Loaded> {
  const key = `${f.path}|${f.stat.mtime}|${f.stat.size}`, old = LOADED.get(key);
  if (old) return old;
  const p = app.vault.readBinary(f).then(openPacked);
  LOADED.set(key, p); p.catch(() => LOADED.delete(key));
  while (LOADED.size > 8) LOADED.delete(LOADED.keys().next().value as string);
  return p;
}

export class NmrLabBlock extends MarkdownRenderChild {
  private rec!: NmrRecord; private d!: Loaded; private st!: State;
  private root!: HTMLElement; private plot!: HTMLElement; private width = 0; private frame = 0;
  private body: string;
  constructor(private plugin: UniPlugin, el: HTMLElement, src: string, private ctx: MarkdownPostProcessorContext) { super(el); this.body = src; }
  onload() { void this.start(); }
  onunload() { window.cancelAnimationFrame(this.frame); }

  private error(text: string) { this.root.empty(); this.root.createDiv({ cls: "nl-error", text }); }
  private async start() {
    this.root = this.containerEl.createDiv({ cls: "nl" });
    const o = yamlRecord(this.body);
    this.rec = fromYaml(o);
    if (this.body.trim() && !Object.keys(o).length) { this.error("This block is not readable YAML. Nothing was changed; correct it in source mode."); return; }
    if (!this.rec.file) { this.error("nmr-lab: no file given. Use the command “Import Bruker 1D NMR”."); return; }
    const f = this.plugin.app.metadataCache.getFirstLinkpathDest(this.rec.file, this.ctx.sourcePath);
    if (!f) { this.error(`nmr-lab: “${this.rec.file}” not found`); return; }
    try { this.d = await load(this.plugin.app, f); } catch (e) { this.error("Could not show this spectrum: " + (e instanceof Error ? e.message : String(e))); return; }
    const key = `${this.ctx.sourcePath}::${this.rec.file}`;
    this.st = STATES.get(key) ?? { mode: "view", undo: [] }; STATES.set(key, this.st);
    this.draw();
    const watch = new ResizeObserver(() => { const w = Math.round(this.plot?.clientWidth ?? 0); if (w > 0 && w !== this.width) this.later(); });
    watch.observe(this.root); this.register(() => watch.disconnect());
  }

  // ---------------------------------------------------------------- saving
  /** Writes the changed record into the note. The step before is kept for Undo. */
  private async save(change: (r: NmrRecord) => void | boolean, undo = true) {
    const next = fromYaml(yamlRecord(this.body));
    if (change(next) === false) return;
    await this.write(blockBody(next, this.d), undo);
  }
  private async write(body: string, undo: boolean) {
    const app = this.plugin.app, note = app.vault.getAbstractFileByPath(this.ctx.sourcePath), was = this.body;
    if (body.trim() === was.trim()) return;
    if (note instanceof TFile) {
      const txt = await app.vault.read(note), open = openRanges(txt), info = this.ctx.getSectionInfo(this.containerEl);
      if (open && info) { const pos = txt.split("\n").slice(0, info.lineStart).reduce((s, l) => s + l.length + 1, 0); if (!allowed(open, pos, pos)) { lockedNotice(); return; } }
    }
    try {
      if (!(await changeBlock(app, this.containerEl, this.ctx, was, () => ({ body })))) { changedNotice(); return; }
      if (undo) { this.st.undo.push(was); if (this.st.undo.length > 30) this.st.undo.shift(); }
      this.body = body; this.rec = fromYaml(yamlRecord(body));
      if (this.containerEl.isConnected) this.draw();
    } catch (e) { failed("Could not save the change", e); }
  }
  private async undo() { const b = this.st.undo.pop(); if (b !== undefined) await this.write(b.trimEnd(), false); }

  // ---------------------------------------------------------------- the block
  private draw() {
    const r = this.root, m = this.rec.meta; r.empty();
    const head = r.createDiv({ cls: "nl-head" }), title = head.createDiv({ cls: "nl-title" });
    title.createSpan({ cls: "nl-nuc", text: nucleusLabel(m.nucleus) || "?" });
    const names = title.createDiv({ cls: "nl-names" });
    names.createDiv({ cls: "nl-name", text: [m.batch, m.sample].filter(Boolean).join(" · ") || m.title || this.rec.file });
    if (m.title && (m.batch || m.sample)) names.createDiv({ cls: "nl-sub", text: m.title });

    const tools = head.createDiv({ cls: "nl-tools" }), seg = tools.createDiv({ cls: "nl-seg", attr: { role: "group", "aria-label": "Tool" } });
    for (const [id, text, tip] of [["view", "Zoom", "Drag across the spectrum to zoom in"], ["peak", "Peak", "Click a peak to note its shift"], ["integral", "Integrate", "Drag across a signal to integrate it"]] as Array<[Mode, string, string]>) {
      const b = seg.createEl("button", { text, attr: { "aria-label": tip, "aria-pressed": String(this.st.mode === id) } });
      b.onclick = () => { this.st.mode = id; seg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); this.paint(); this.hint(); };
    }
    const ib = (icon: string, tip: string, fn: (e: MouseEvent) => void, off = false) => { const b = tools.createEl("button", { cls: "clickable-icon nl-ib", attr: { "aria-label": tip } }); setIcon(b, icon); b.disabled = off; b.onclick = fn; return b; };
    ib("undo-2", "Undo the last change", () => { void this.undo(); }, !this.st.undo.length);
    ib("wand-2", "Propose signals", () => { void this.proposeAll(); });
    ib("hexagon", "Structure", (e) => { void this.structureMenu(e); });
    ib("more-horizontal", "Copy / export", (e) => this.exportMenu(e));

    const facts = r.createDiv({ cls: "nl-facts" });
    const fact = (k: MetaKey, v: string) => { const x = facts.createEl("button", { cls: "nl-fact" + (v ? "" : " is-open"), attr: { "aria-label": v ? (this.rec.manual.includes(k) ? "Entered by hand. Click to change." : "Read from the Bruker files. Click to change.") : "Not in the files. Click to enter it." } }); x.createSpan({ cls: "nl-fact-k", text: META_TEXT[k] }); x.createSpan({ cls: "nl-fact-v", text: v || "not confirmed" }); if (v && this.rec.manual.includes(k)) setIcon(x.createSpan({ cls: "nl-fact-m" }), "pencil"); x.onclick = () => this.editMeta(); };
    fact("solvent", solventText(m.solvent)); fact("frequency", m.frequency ?? ""); fact("temperature", m.temperature ?? ""); fact("batch", m.batch ?? ""); fact("dataset", m.dataset ?? ""); fact("expno", m.expno ?? ""); fact("procno", m.procno ?? "");
    if (this.rec.sha256 && this.rec.sha256 !== this.d.hash) r.createDiv({ cls: "nl-warn", text: "The spectrum file is not the one that was imported (checksum differs). Check it before you use these values." });

    // described by a hidden text: an aria-label would open Obsidian's tooltip over the table
    const id = ["nl-help", ++count].join("-"); r.createSpan({ cls: "nl-sr", text: "NMR spectrum. Arrow keys move, plus and minus zoom, 0 shows everything.", attr: { id } });
    this.plot = r.createDiv({ cls: "nl-plot", attr: { tabindex: "0", role: "application", "aria-labelledby": id } });
    const foot = r.createDiv({ cls: "nl-foot" });
    this.hintEl = foot.createSpan({ cls: "nl-hint", attr: { "aria-live": "polite" } });
    const zoom = foot.createDiv({ cls: "nl-zoom" });
    const zb = (icon: string, tip: string, fn: () => void) => { const b = zoom.createEl("button", { cls: "clickable-icon nl-ib", attr: { "aria-label": tip } }); setIcon(b, icon); b.onclick = fn; };
    zb("minus", "Lower", () => this.look((v) => ({ ...v, gain: v.gain / 1.5 }))); zb("plus", "Taller", () => this.look((v) => ({ ...v, gain: v.gain * 1.5 }))); zb("maximize-2", "Whole spectrum", () => { this.st.view = undefined; this.paint(); });
    this.paint(); this.hint(); this.pointer();

    if (this.rec.structure || this.rec.signals.length) { const low = r.createDiv({ cls: "nl-low" + (this.rec.structure ? " has-structure" : "") }); if (this.rec.structure) this.structure(low.createDiv({ cls: "nl-struct" })); this.table(low.createDiv({ cls: "nl-tablebox" })); }
    this.summary(r);
  }

  private hintEl!: HTMLElement;
  private hint() {
    const t = { view: "Drag to zoom in, double-click to show everything. Ctrl/Cmd + wheel zooms, Shift + wheel moves.", peak: "Click near a peak. Its highest point is taken.", integral: "Drag across one signal. The area between both ends is measured without baseline correction." }[this.st.mode];
    this.hintEl.setText(t);
  }
  private view(): View { return clampView(this.st.view ?? fullView(this.d.x), this.d.x); }
  private look(f: (v: View) => View) { this.st.view = clampView(f(this.view()), this.d.x); this.later(); }
  private later() { window.cancelAnimationFrame(this.frame); this.frame = window.requestAnimationFrame(() => this.paint()); }
  private paint() {
    if (!this.plot) return;
    this.width = Math.round(this.plot.clientWidth) || 760;
    const brush = this.plot.querySelector(".nl-brush"), box = this.plot.querySelector<HTMLElement>(".nl-canvas") ?? this.plot.createDiv({ cls: "nl-canvas" });
    setSvg(box, plotSvg(this.d, this.rec, { width: Math.max(320, this.width), height: HEIGHT, view: this.view(), selected: this.st.selected }));
    if (brush) this.plot.appendChild(brush);
    this.plot.dataset.mode = this.st.mode;
  }
  private select(id: string | undefined) {
    this.st.selected = id; this.paint();
    this.root.querySelectorAll<HTMLElement>("tr[data-id]").forEach((t) => t.toggleClass("is-on", t.dataset.id === id));
    const atoms = new Set(this.rec.signals.find((s) => s.id === id)?.atoms ?? []);
    this.root.querySelectorAll<SVGElement>(".nl-atom").forEach((a) => a.classList.toggle("is-on", atoms.has(Number(a.dataset.atom))));
  }

  private pointer() {
    const p = this.plot, brush = p.createDiv({ cls: "nl-brush" }); let from: number | null = null, moved = false, last = 0;
    const at = (e: MouseEvent) => { const b = p.getBoundingClientRect(); return Math.min(this.width - PAD.right, Math.max(PAD.left, e.clientX - b.left)); };
    const end = () => { from = null; brush.removeClass("is-on"); };
    p.addEventListener("pointerdown", (e) => { if (e.button !== 0) return; from = at(e); moved = false; p.setPointerCapture(e.pointerId); });
    p.addEventListener("pointermove", (e) => {
      if (from === null) return; const to = at(e); if (!moved && Math.abs(to - from) < 5) return; moved = true;
      if (this.st.mode === "peak") return;
      brush.addClass("is-on"); brush.setCssStyles({ left: `${Math.min(from, to)}px`, width: `${Math.abs(to - from)}px` });
    });
    p.addEventListener("pointercancel", end);
    p.addEventListener("pointerup", (e) => {
      if (from === null) return; const a = from, b = at(e), drag = moved; end();
      const v = this.view(), pa = ppmOf(a, v, this.width), pb = ppmOf(b, v, this.width);
      // own double click: the first click redraws the picture, and the browser then drops its dblclick
      const twice = !drag && e.timeStamp - last < 400; last = drag || twice ? 0 : e.timeStamp;
      if (twice && this.st.mode === "view") { this.st.view = undefined; this.paint(); return; }
      if (!drag && this.st.mode !== "peak") { const g = activeDocument.elementFromPoint(e.clientX, e.clientY)?.closest<SVGElement>("[data-id]"); this.select(g?.dataset.id); return; }
      if (this.st.mode === "view") { this.st.view = clampView({ hi: Math.max(pa, pb), lo: Math.min(pa, pb), gain: v.gain }, this.d.x); this.paint(); return; }
      if (this.st.mode === "integral") { void this.save((r) => {
        const near = (Math.abs(v.hi - v.lo) / this.width) * 3, a = Math.max(pa, pb), z = Math.min(pa, pb), same = r.signals.find((s) => s.from !== undefined && Math.abs(s.from - a) <= near && Math.abs(s.to! - z) <= near);
        if (same) { this.select(same.id); new Notice(`This range is already ${same.id}`); return false; }
        this.st.selected = addRange(r, this.d, pa, pb).id; return true;
      }); return; }
      const width = Math.abs(ppmOf(b + 8, v, this.width) - pb);
      void this.save((r) => { const s = addPeak(r, this.d, pb, width); if (!s) { new Notice("There is no new peak above the noise here"); return false; } this.st.selected = s.id; return true; });
    });
    p.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey) return; // the note scrolls as usual
      e.preventDefault(); const c = ppmOf(at(e), this.view(), this.width), turn = e.deltaY || e.deltaX;
      if (e.shiftKey) this.look((v) => { const s = (v.hi - v.lo) * Math.sign(turn) * 0.08; return { ...v, hi: v.hi - s, lo: v.lo - s }; });
      else { const k = Math.exp(Math.max(-60, Math.min(60, turn)) * 0.004); this.look((v) => ({ ...v, hi: c + (v.hi - c) * k, lo: c - (c - v.lo) * k })); }
    }, { passive: false });
    p.addEventListener("keydown", (e) => {
      const move = (q: number) => this.look((v) => { const s = (v.hi - v.lo) * q; return { ...v, hi: v.hi + s, lo: v.lo + s }; }), zoom = (k: number) => this.look((v) => { const c = (v.hi + v.lo) / 2, h = ((v.hi - v.lo) / 2) * k; return { ...v, hi: c + h, lo: c - h }; });
      const keys: Record<string, () => void> = { ArrowLeft: () => move(0.1), ArrowRight: () => move(-0.1), "+": () => zoom(0.7), "=": () => zoom(0.7), "-": () => zoom(1 / 0.7), ArrowUp: () => this.look((v) => ({ ...v, gain: v.gain * 1.25 })), ArrowDown: () => this.look((v) => ({ ...v, gain: v.gain / 1.25 })), "0": () => { this.st.view = undefined; this.paint(); }, Escape: () => this.select(undefined) };
      const f = keys[e.key]; if (f && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); f(); }
    });
  }

  // ---------------------------------------------------------------- signals
  private table(host: HTMLElement) {
    const r = this.rec, n = r.meta.nucleus, h = isProton(n), v = integrals(r, this.d);
    if (!r.signals.length) { host.createDiv({ cls: "nl-empty", text: "No signals yet. Integrate a signal, pick a peak, or let ChemEdit propose them." }); return; }
    const t = host.createEl("table", { cls: "nl-table" }), hr = t.createEl("thead").createEl("tr");
    for (const x of ["No.", "δ / ppm", "Range / ppm", "Mult.", "J / Hz", r.reference ? "Integral" : "Area", ...(h ? ["H (stated)"] : []), "Assignment", "State", ""]) hr.createEl("th", { text: x });
    const tb = t.createEl("tbody");
    for (const s of r.signals) {
      const row = tb.createEl("tr", { cls: s.id === this.st.selected ? "is-on" : "", attr: { "data-id": s.id } }), val = v.get(s.id);
      row.onclick = () => this.select(s.id === this.st.selected ? undefined : s.id);
      row.ondblclick = () => this.editSignal(s);
      row.createEl("td", { cls: "nl-id", text: s.id });
      row.createEl("td", { cls: "nl-num", text: shiftText(s.shift, n, 1) });
      row.createEl("td", { cls: "nl-num nl-soft", text: s.from === undefined ? "–" : `${shiftText(s.from, n)}–${shiftText(s.to!, n)}` });
      row.createEl("td", { text: s.mult || "–" });
      row.createEl("td", { cls: "nl-num", text: s.J?.map((j) => j.toFixed(1)).join(", ") || "–" });
      const area = row.createEl("td", { cls: "nl-num" });
      area.createSpan({ text: val ? (val.norm === undefined ? areaText(val.area) : val.norm.toFixed(2)) : "–" });
      if (r.reference?.id === s.id) area.createSpan({ cls: "nl-ref", text: "ref.", attr: { "aria-label": "All integrals are relative to this signal" } });
      if (h) { const off = val?.norm !== undefined && s.nH ? Math.abs(val.norm - s.nH) / s.nH : 0, c = row.createEl("td", { cls: "nl-num" + (off > 0.15 ? " is-off" : ""), text: s.nH ? `${s.nH}H` : "–" }); if (off > 0.15) c.setAttribute("aria-label", "Differs from the integral by more than 15 %"); }
      const as = row.createEl("td", { cls: "nl-assign" });
      if (s.atoms?.length) as.createSpan({ cls: "nl-atoms", text: s.atoms.join(", ") });
      if (s.assign) as.createSpan({ text: s.assign });
      if (s.note) void MarkdownRenderer.render(this.plugin.app, s.note, as.createDiv({ cls: "nl-note" }), this.ctx.sourcePath, this);
      const state = row.createEl("td"); state.createSpan({ cls: `nl-kind is-${s.kind}`, text: KIND_TEXT[s.kind] }); state.createSpan({ cls: "nl-origin", text: s.origin === "auto" ? "automatic" : "by hand" });
      const more = row.createEl("td", { cls: "nl-more" }).createEl("button", { cls: "clickable-icon nl-ib", attr: { "aria-label": `Edit ${s.id}` } }); setIcon(more, "more-horizontal");
      more.onclick = (e) => { e.stopPropagation(); this.signalMenu(e, s); };
    }
  }
  private change(id: string, f: (s: Signal) => void) { return this.save((r) => { const s = r.signals.find((x) => x.id === id); if (!s) return false; f(s); r.signals.sort((a, b) => b.shift - a.shift); return true; }); }
  private signalMenu(e: MouseEvent, s: Signal) {
    const m = new Menu();
    m.addItem((i) => i.setTitle("Edit…").setIcon("pencil").onClick(() => this.editSignal(s)));
    m.addItem((i) => i.setTitle("Show in the spectrum").setIcon("zoom-in").onClick(() => { const a = s.from ?? s.shift + 0.1, b = s.to ?? s.shift - 0.1, p = Math.max((a - b) * 0.6, 0.02); this.st.view = clampView({ hi: a + p, lo: b - p, gain: 1 }, this.d.x); this.select(s.id); }));
    if (s.from !== undefined) m.addItem((i) => i.setTitle("Use as integral reference…").setIcon("scale").onClick(() => this.reference(s)));
    if (this.rec.reference?.id === s.id) m.addItem((i) => i.setTitle("Remove the reference").setIcon("x").onClick(() => { void this.save((r) => { r.reference = undefined; }); }));
    m.addSeparator();
    for (const k of KINDS) m.addItem((i) => i.setTitle(KIND_TEXT[k]).setChecked(s.kind === k).onClick(() => { void this.change(s.id, (x) => { x.kind = k; }); }));
    m.addSeparator();
    m.addItem((i) => i.setTitle("Delete").setIcon("trash-2").onClick(() => { void this.save((r) => { r.signals = r.signals.filter((x) => x.id !== s.id); if (r.reference?.id === s.id) r.reference = undefined; }); }));
    m.showAtMouseEvent(e);
  }
  private reference(s: Signal) {
    const h = isProton(this.rec.meta.nucleus); let v = String(this.rec.reference?.id === s.id ? this.rec.reference.value : s.nH ?? 1);
    const m = new Modal(this.plugin.app); m.modalEl.addClass("nl-modal"); m.titleEl.setText("Integral reference");
    m.contentEl.createEl("p", { cls: "nl-lead", text: h ? "Set the number of hydrogens of a signal you are sure about. All other integrals are calculated from it." : "The areas of this nucleus do not show the number of atoms in a routine measurement. Use a reference only for quantitative conditions." });
    new Setting(m.contentEl).setName(h ? "Hydrogens of this signal" : "Value of this signal").addText((t) => { t.setValue(v).onChange((x) => { v = x; }); t.inputEl.type = "number"; t.inputEl.min = "0"; t.inputEl.step = "any"; });
    const row = m.contentEl.createDiv({ cls: "modal-button-container" }); row.createEl("button", { text: "Cancel" }).onclick = () => m.close();
    row.createEl("button", { cls: "mod-cta", text: "Apply" }).onclick = () => { const x = Number(v); if (!(x > 0)) { new Notice("Enter a number above 0"); return; } m.close(); void this.save((r) => { r.reference = { id: s.id, value: x }; }); };
    m.open();
  }
  private editSignal(s: Signal) { new SignalModal(this.plugin, this.rec, this.d, s, (n) => this.change(s.id, (x) => { for (const k of Object.keys(x)) delete (x as unknown as Record<string, unknown>)[k]; Object.assign(x, n); })).open(); }
  private async proposeAll() {
    await this.save((r) => { const l = propose(r, this.d); if (!l.length) { new Notice("No new signals found"); return false; } new Notice(`Proposed ${l.length} signals, marked as automatic. Check each of them.`, 8000); return true; });
  }
  private editMeta() { new MetaModal(this.plugin.app, this.rec, (v) => this.save((r) => { for (const k of META) { const now = v[k]?.trim() ?? ""; if (now === (r.meta[k] ?? "")) continue; if (now) r.meta[k] = now; else delete r.meta[k]; if (!r.manual.includes(k)) r.manual.push(k); } })).open(); }

  // ---------------------------------------------------------------- structure
  private structure(host: HTMLElement) {
    try { setSvg(host, structureSvg(this.rec.structure!, new Set(this.rec.signals.find((s) => s.id === this.st.selected)?.atoms ?? []))); }
    catch (e) { host.createDiv({ cls: "nl-error", text: "Could not draw the structure: " + (e instanceof Error ? e.message : String(e)) }); return; }
    host.querySelectorAll<SVGElement>(".nl-atom").forEach((a) => a.addEventListener("click", () => { const k = Number(a.dataset.atom); this.select(this.rec.signals.find((s) => s.atoms?.includes(k))?.id); }));
    if (!isProton(this.rec.meta.nucleus)) return;
    let total: number | undefined; try { total = hydrogens(this.rec.structure!); } catch { /* no formula */ }
    const stated = this.rec.signals.reduce((q, s) => q + (s.kind === "signal" ? s.nH ?? 0 : 0), 0);
    if (total !== undefined) host.createDiv({ cls: "nl-count", text: `Stated ${stated} H of ${total} H in the structure` });
  }
  private async setStructure(smiles: string | undefined) {
    if ((smiles ?? "") === (this.rec.structure ?? "")) return;
    if (this.rec.signals.some((s) => s.atoms?.length) && !(await askConfirm(this.plugin.app, "The atom numbers of the assignments belong to the old structure. They are removed when you change it; Undo brings them back.", "Change the structure"))) return;
    await this.save((r) => { r.structure = smiles; for (const s of r.signals) s.atoms = undefined; });
  }
  private async structureMenu(e: MouseEvent) {
    const m = new Menu(), note = this.plugin.app.vault.getAbstractFileByPath(this.ctx.sourcePath), list = note instanceof TFile ? await structuresOf(this.plugin, note) : [];
    for (const x of list.slice(0, 12)) m.addItem((i) => i.setTitle(x.name).setIcon("link").setChecked(this.rec.structure === x.smiles).onClick(() => { void this.setStructure(x.smiles); }));
    if (list.length) m.addSeparator();
    m.addItem((i) => i.setTitle(this.rec.structure ? "Edit the structure…" : "Draw a structure…").setIcon("hexagon").onClick(() => this.plugin.openEditor(this.rec.structure ? parseAny(this.rec.structure) : null, (r) => { if (r.smiles) void this.setStructure(r.smiles); }, { title: "Structure of this sample", saveLabel: "Use" })));
    if (this.rec.structure) m.addItem((i) => i.setTitle("Remove the structure").setIcon("trash-2").onClick(() => { void this.setStructure(undefined); }));
    m.showAtMouseEvent(e);
  }

  // ---------------------------------------------------------------- text and files
  private summary(host: HTMLElement) {
    const q = report(this.rec), box = host.createDiv({ cls: "nl-report" });
    if (q.text) {
      box.createDiv({ cls: "nl-report-text", text: q.text });
      const row = box.createDiv({ cls: "nl-report-row" }), open: string[] = [];
      if (q.openH) open.push(`${q.openH} signals without a stated number of H`); if (q.left) open.push(`${q.left} signals left out (solvent, impurity or uncertain)`);
      const o = row.createSpan({ cls: "nl-soft" }); open.forEach((x) => o.createSpan({ cls: "nl-open", text: x }));
      const acts = row.createDiv({ cls: "nl-acts" });
      acts.createEl("button", { text: "Copy" }).onclick = () => { void this.copy(q.text, "NMR text copied"); };
      acts.createEl("button", { text: "Insert below" }).onclick = async () => { if (!(await insertAfterBlock(this.plugin.app, this.containerEl, this.ctx, q.text))) changedNotice(); };
    }
    box.createDiv({ cls: "nl-source", text: "Redrawn by ChemEdit from the processed Bruker data (1r). This is not a TopSpin plot." });
  }
  private async copy(text: string, done: string) { try { await navigator.clipboard.writeText(text); new Notice(done); } catch { new Notice("Could not access the clipboard"); } }
  private base() { return this.rec.file.replace(/\.bruker(_\d+)?\.zip$|\.zip$/i, ""); }
  private svgFile(whole: boolean): string {
    const m = this.rec.meta, title = [m.batch, m.sample, nucleusLabel(m.nucleus) + " NMR", m.frequency, solventText(m.solvent), m.temperature, m.expno && `EXPNO ${m.expno}`, m.procno && `PROCNO ${m.procno}`].filter(Boolean).join(" · ");
    const desc = `${inNote("由 ChemEdit 繁體中文版（非官方）依 Bruker 1r 重繪，並非 TopSpin 原生輸出。", "Redrawn from Bruker 1r by the unofficial Traditional Chinese edition of ChemEdit; not a native TopSpin plot.")} ${this.rec.file}; SHA-256(1r) ${this.d.hash}; ${SOURCE_URL}`;
    return plotSvg(this.d, this.rec, { width: 1000, height: 360, view: whole ? fullView(this.d.x) : this.view(), file: { title, desc } });
  }
  private exportMenu(e: MouseEvent) {
    const m = new Menu(), v = this.view(), save = (name: string, data: string) => { void this.plugin.saveExport(name, data).catch((x) => failed("Could not save the file", x)); };
    m.addItem((i) => i.setTitle("Save signals (CSV)").setIcon("table").onClick(() => save(`${this.base()}_signals.csv`, signalsCsv(this.rec, this.d))));
    m.addItem((i) => i.setTitle("Save data points, whole spectrum (CSV)").setIcon("sheet").onClick(() => save(`${this.base()}_points.csv`, pointsCsv(this.d))));
    m.addItem((i) => i.setTitle("Save data points, shown range (CSV)").setIcon("sheet").onClick(() => save(`${this.base()}_range.csv`, pointsCsv(this.d, [v.hi, v.lo]))));
    m.addSeparator();
    m.addItem((i) => i.setTitle("Save shown range as vector SVG").setIcon("image-down").onClick(() => save(`${this.base()}_redrawn.svg`, this.svgFile(false))));
    m.addItem((i) => i.setTitle("Save whole spectrum as vector SVG").setIcon("image-down").onClick(() => save(`${this.base()}_redrawn.svg`, this.svgFile(true))));
    m.addSeparator();
    m.addItem((i) => i.setTitle("Batch, solvent and other details…").setIcon("list").onClick(() => this.editMeta()));
    m.showAtMouseEvent(e);
  }
}

const hydrogens = (smiles: string): number | undefined => { const f = computeProperties(parseAny(smiles))?.formula; if (!f) return undefined; const m = /H(?![a-z])(\d*)/.exec(f); return m ? parseInt(m[1] || "1", 10) : 0; };
/** Structure with numbered atoms that can be clicked. The numbers follow the order of the atoms in the stored SMILES. */
export function structureSvg(smiles: string, on: Set<number>): string {
  const doc = parseAny(smiles), b = 30, svg = renderSVG(doc, { bondLength: b, color: "currentColor", padding: 16, maxWidth: 300, maxHeight: 240 });
  const at = new Map(doc.atoms.map((a) => [a.id, a]));
  const marks = doc.atoms.map((a, k) => {
    // the number stands on the side without bonds
    let vx = 0, vy = 0; for (const q of doc.bonds) { const o = q.a === a.id ? at.get(q.b) : q.b === a.id ? at.get(q.a) : undefined; if (o) { const l = Math.hypot(a.x - o.x, a.y - o.y) || 1; vx += (a.x - o.x) / l; vy += (a.y - o.y) / l; } }
    const l = Math.hypot(vx, vy), [ux, uy] = l > 0.2 ? [vx / l, vy / l] : [0.7, -0.7], x = a.x * b, y = a.y * b;
    return `<circle class="nl-atom${on.has(k + 1) ? " is-on" : ""}" data-atom="${k + 1}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(b * 0.42).toFixed(1)}"/><text class="nl-anum" text-anchor="middle" x="${(x + ux * b * 0.5).toFixed(1)}" y="${(y + uy * b * 0.5 + 3).toFixed(1)}">${k + 1}</text>`;
  });
  return svg.replace(/<\/svg>\s*$/, `<g>${marks.join("")}</g></svg>`);
}

/** All fields of one signal. Nothing is saved before "Save". */
class SignalModal extends Modal {
  private s: Signal;
  constructor(private plugin: UniPlugin, private rec: NmrRecord, private d: Loaded, private old: Signal, private done: (s: Signal) => unknown) { super(plugin.app); this.s = { ...old, J: old.J?.slice(), atoms: old.atoms?.slice() }; }
  onOpen() { this.modalEl.addClass("nl-modal", "nl-wide"); this.build(); }
  private build() {
    const c = this.contentEl, s = this.s, n = this.rec.meta.nucleus; c.empty(); this.titleEl.setText(`Signal ${s.id}`);
    const num = (name: string, v: number | undefined, set: (x: number | undefined) => void) => new Setting(c).setName(name).addText((t) => { t.setValue(v === undefined ? "" : String(Number(v.toFixed(4)))).onChange((x) => { const q = x.trim() === "" ? undefined : Number(x); t.inputEl.toggleClass("nl-bad", q !== undefined && !Number.isFinite(q)); set(q); }); t.inputEl.inputMode = "decimal"; });
    num("Shift δ (ppm)", s.shift, (x) => { s.shift = x ?? NaN; });
    if (s.from !== undefined) {
      const at = new Setting(c).setName("Integration range (ppm)");
      for (const k of ["from", "to"] as const) at.addText((t) => { t.setValue(String(Number(s[k]!.toFixed(4)))).onChange((x) => { s[k] = Number(x); }); t.inputEl.addClass("nl-short"); t.inputEl.setAttribute("aria-label", k === "from" ? "From" : "To"); });
      at.addButton((b) => b.setButtonText("Analyse again").setTooltip("Shift, multiplicity and J from this range").onClick(() => { if (!this.rangeOk()) return; const a = Math.max(s.from!, s.to!), z = Math.min(s.from!, s.to!); Object.assign(s, { mult: undefined, J: undefined, lines: undefined }, analyse(this.d, a, z, n)); this.build(); }));
    }
    new Setting(c).setName("Multiplicity").setDesc("First-order patterns only. m = multiplet, not resolved, or not certain.").addDropdown((d) => { for (const m of [...new Set([...MULTS, s.mult ?? ""])]) d.addOption(m, m || "–"); d.setValue(s.mult ?? "").onChange((v) => { s.mult = v || undefined; }); });
    let bad = false;
    new Setting(c).setName("J (Hz)").setDesc("Several values with commas").addText((t) => t.setValue(s.J?.map((j) => String(Number(j.toFixed(1)))).join(", ") ?? "").onChange((v) => { const l = v.split(/[,;，、\s]+/).filter(Boolean).map(Number); bad = l.some((x) => !(x > 0)); t.inputEl.toggleClass("nl-bad", bad); s.J = l.length ? l : undefined; }));
    if (isProton(n)) num("Number of H (your statement)", s.nH, (x) => { s.nH = x; });
    new Setting(c).setName("Assignment").setDesc("For example OCH₂ or H-3").addText((t) => t.setValue(s.assign ?? "").onChange((v) => { s.assign = v.trim() || undefined; }));
    if (this.rec.structure) {
      const box = c.createDiv({ cls: "nl-assignbox" }), info = box.createDiv({ cls: "nl-soft" }), pic = box.createDiv({ cls: "nl-struct" });
      const say = () => info.setText(s.atoms?.length ? `Atoms ${s.atoms.join(", ")}` : "Click the atoms this signal belongs to");
      try {
        setSvg(pic, structureSvg(this.rec.structure, new Set(s.atoms ?? []))); say();
        pic.querySelectorAll<SVGElement>(".nl-atom").forEach((a) => a.addEventListener("click", () => { const k = Number(a.dataset.atom), set = new Set(s.atoms ?? []); if (!set.delete(k)) set.add(k); s.atoms = [...set].sort((p, q) => p - q); a.classList.toggle("is-on", set.has(k)); say(); }));
      } catch { info.setText("The structure cannot be drawn"); }
    } else c.createEl("p", { cls: "nl-soft", text: "Add a structure with the hexagon button to link this signal to atoms." });
    new Setting(c).setName("State").addDropdown((d) => { for (const k of KINDS) d.addOption(k, KIND_TEXT[k]); d.setValue(s.kind).onChange((v) => { s.kind = v as Kind; }); });
    const nt = new Setting(c).setName("Note").setDesc("Evidence or doubt. Links such as [[EXP-001]] work."); nt.addTextArea((t) => { t.setValue(s.note ?? "").onChange((v) => { s.note = v.trim() || undefined; }); t.inputEl.rows = 2; });
    const row = c.createDiv({ cls: "modal-button-container" }); row.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    row.createEl("button", { cls: "mod-cta", text: "Save" }).onclick = () => {
      if (!Number.isFinite(s.shift) || bad || (s.nH !== undefined && !(s.nH > 0))) { new Notice("Please correct the marked values"); return; }
      if (s.from !== undefined) { if (!this.rangeOk()) return; [s.from, s.to] = [Math.max(s.from, s.to!), Math.min(s.from, s.to!)]; }
      // a value that a person changed is no longer an automatic one
      const key = (q: Signal) => JSON.stringify([q.shift, q.from, q.to, q.mult, q.J]); if (key(s) !== key(this.old)) s.origin = "manual";
      this.close(); void this.done(s);
    };
  }
  private rangeOk(): boolean { const f = fullView(this.d.x), { from, to } = this.s, ok = [from, to].every((q) => q !== undefined && Number.isFinite(q) && q <= f.hi && q >= f.lo) && from !== to; if (!ok) new Notice("The range lies outside the spectrum"); return ok; }
  onClose() { this.contentEl.empty(); }
}

class MetaModal extends Modal {
  constructor(app: App, private rec: NmrRecord, private done: (v: Partial<Record<MetaKey, string>>) => unknown) { super(app); }
  onOpen() {
    this.modalEl.addClass("nl-modal"); this.titleEl.setText("Details of this spectrum");
    const c = this.contentEl, v = { ...this.rec.meta };
    c.createEl("p", { cls: "nl-lead", text: "Fields without a pencil were read from the Bruker files. What you enter here is marked as entered by hand; the files stay as they are." });
    for (const k of META) { const s = new Setting(c).setName(META_TEXT[k]); if (this.rec.manual.includes(k)) s.setDesc("Entered by hand"); s.addText((t) => t.setPlaceholder("not confirmed").setValue(v[k] ?? "").onChange((x) => { v[k] = x; })); }
    const row = c.createDiv({ cls: "modal-button-container" }); row.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    row.createEl("button", { cls: "mod-cta", text: "Save" }).onclick = () => { this.close(); void this.done(v); };
  }
  onClose() { this.contentEl.empty(); }
}
