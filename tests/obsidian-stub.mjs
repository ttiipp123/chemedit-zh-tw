// The few names of the "obsidian" module that the tested files need while loading. Nothing here draws or saves.
import YAML from "yaml";
class Base { constructor(app) { this.app = app; } }
export class Modal extends Base {} export class FuzzySuggestModal extends Base {} export class SuggestModal extends Base {} export class MarkdownRenderChild {} export class Component {} export class ItemView {} export class MarkdownView {} export class PluginSettingTab {} export class TextFileView {} export class FileView {}
export class TFile {} export class TFolder {} export class Notice {} export class Menu {} export class Setting {} export class View {} export class Plugin {}
export const Platform = {}, MarkdownRenderer = {}, moment = () => ({ format: () => "" });
export const normalizePath = (p) => p, setIcon = () => {}, setTooltip = () => {}, addIcon = () => {}, requestUrl = () => { throw new Error("offline"); }, debounce = (f) => f, getLanguage = () => "en";
export const parseYaml = (s) => YAML.parse(s), stringifyYaml = (o) => YAML.stringify(o);
