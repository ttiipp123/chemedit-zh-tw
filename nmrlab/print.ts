// One spectrum for the printed record: the picture, where it comes from, and the table of the values. Reads only.
import type { App, TFile } from "obsidian";
import { t } from "../universal/i18n/i18n";
import { yamlRecord } from "../universal/plugin/blockopts";
import { openPacked } from "./bruker";
import { META, fromYaml, integrals, isProton, nucleusLabel, report, shiftText, solventText, type Kind, type MetaKey } from "./model";
import { fullView, plotSvg } from "./plot";

export const META_TEXT: Record<MetaKey, string> = { batch: "Batch", sample: "Sample", nucleus: "Nucleus", frequency: "Frequency", solvent: "Solvent", temperature: "Temperature", dataset: "Data set", expno: "EXPNO", procno: "PROCNO", title: "Title" };
export const KIND_TEXT: Record<Kind, string> = { signal: "Signal", solvent: "Solvent", impurity: "Impurity", uncertain: "Uncertain" };
export interface Printed { svg: string; facts: string; head: string[]; rows: string[][]; text: string; warning: string; hash: string }

export async function printed(app: App, yaml: string, file: TFile): Promise<Printed> {
  const r = fromYaml(yamlRecord(yaml)), d = await openPacked(await app.vault.readBinary(file)), n = r.meta.nucleus, h = isProton(n), v = integrals(r, d);
  const value = (k: MetaKey) => (k === "solvent" ? solventText(r.meta[k]) : k === "nucleus" ? nucleusLabel(n) : r.meta[k] ?? "");
  return {
    svg: plotSvg(d, r, { width: 1000, height: 360, view: fullView(d.x), file: { title: r.meta.title ?? "", desc: "" } }),
    facts: META.filter(value).map((k) => `${t(META_TEXT[k])}: ${value(k)}${r.manual.includes(k) ? ` (${t("by hand")})` : ""}`).join("  ·  "),
    head: ["No.", "δ / ppm", "Range / ppm", "Mult.", "J / Hz", r.reference ? "Integral" : "Area", ...(h ? ["H (stated)"] : []), "Assignment", "State"].map((x) => t(x)),
    rows: r.signals.map((s) => { const a = v.get(s.id); return [s.id, shiftText(s.shift, n, 1), s.from === undefined ? "–" : `${shiftText(s.from, n)}–${shiftText(s.to!, n)}`, s.mult || "–", s.J?.map((j) => j.toFixed(1)).join(", ") || "–", !a ? "–" : a.norm === undefined ? a.area.toExponential(2) : a.norm.toFixed(2) + (r.reference?.id === s.id ? ` (${t("ref.")})` : ""), ...(h ? [s.nH ? `${s.nH}H` : "–"] : []), [s.atoms?.length ? `[${s.atoms.join(", ")}]` : "", s.assign, s.note?.replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2")].filter(Boolean).join(" "), `${t(KIND_TEXT[s.kind])}, ${t(s.origin === "auto" ? "automatic" : "by hand")}`]; }),
    text: report(r).text,
    warning: r.sha256 && r.sha256 !== d.hash ? t("The spectrum file is not the one that was imported (checksum differs). Check it before you use these values.") : "",
    hash: d.hash,
  };
}
