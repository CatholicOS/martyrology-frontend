import { getSnapshot, type RegistrySnapshot } from "@/lib/snapshot";
import type { TextPart } from "@/lib/text-url";

// A QID stands alone: no letter, digit or underscore in any script touches it (\b is ASCII-only).
const ID_RE = /\bmr:\d{4}-[a-z]+(?:-[a-z]+)*|(?<![\p{L}\p{N}_])Q[1-9]\d*(?![\p{L}\p{N}_])/gu;
const LATIN_2004 = "martyrologium_romanum_2004";

/**
 * The day page that prints a registry ID, with `#<id>` so the reader finds it there; null for an ID the registry
 * does not know. A deprecated ID opens in the edition it is attested in; a current one in `edition` when that is
 * a 2004 one, else in the 2004 Latin.
 */
export function eulogyPath(id: string, snap: RegistrySnapshot = getSnapshot(), edition: string = LATIN_2004): string | null {
  const e = Object.hasOwn(snap, id) ? snap[id] : undefined;
  if (!e) return null;
  const target = e.deprecated ? (e.attested_in ?? LATIN_2004) : edition.startsWith(LATIN_2004) ? edition : LATIN_2004;
  return `/read/${encodeURIComponent(target)}/${id.slice(3, 5)}/${id.slice(5, 7)}#${id}`;
}

/**
 * A person's permanent link: the path of their eulogy (eulogyPath) with the person's ID (crmedr's
 * `<eulogy ID>/<person slug>`) as its hash, which makes the reader scroll to the person and tint their marks.
 * Null when the registry does not know the eulogy, or the slug is not one (lowercase ASCII words, hyphen-joined).
 */
export function personPath(personId: string, snap: RegistrySnapshot = getSnapshot(), edition: string = LATIN_2004): string | null {
  const cut = personId.indexOf("/");
  if (cut < 0 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(personId.slice(cut + 1))) return null;
  const path = eulogyPath(personId.slice(0, cut), snap, edition);
  return path && `${path.slice(0, path.indexOf("#"))}#${personId}`;
}

export const isExternal = (href: string) => href.startsWith("https://");

/**
 * Split a curator's note into text and links: a Wikidata QID links to its item, and a registry ID to the
 * eulogy's day in an edition that prints it (`#<id>` makes the reader find it there). The
 * registry knows that for certain only of the 2004 family and of a deprecated ID's own edition:
 * a current ID opens in the page's edition when it is a 2004 one, else in the 2004 Latin; a
 * deprecated ID opens in the edition it is attested in. An ID the registry does not know stays
 * plain text.
 */
export function noteParts(text: string, edition: string, snap: RegistrySnapshot = getSnapshot()): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(ID_RE)) {
    const id = m[0];
    if (id.startsWith("Q")) {
      if (m.index > last) parts.push({ text: text.slice(last, m.index) });
      parts.push({ text: id, href: `https://www.wikidata.org/wiki/${id}` });
      last = m.index + id.length;
      continue;
    }
    const href = eulogyPath(id, snap, edition);
    if (!href) continue;
    if (m.index > last) parts.push({ text: text.slice(last, m.index) });
    parts.push({ text: id, href });
    last = m.index + id.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts.length ? parts : [{ text }];
}
