// Examples that the insert commands write into a note, in the language of the screen.
import { t } from "./universal/i18n/i18n";

/** Only the values people read (title, name, text, strategy) are translated; keys, numbers and block types stay. */
export const inWords = (block: string): string => block.replace(/^(\s*(?:- )?(?:title|name|text|strategy): )("?)(.+?)\2$/gm, (line: string, head: string, q: string, value: string) => {
  const said = t(value);
  return said === value ? line : head + JSON.stringify(said);
});
