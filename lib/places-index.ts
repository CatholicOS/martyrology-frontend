import type { Locale } from "@/i18n/routing";
import type { Day } from "@/lib/calendar";
import type { PlaceInfo, PlaceSite, PlacesSnapshot } from "@/lib/places";
import { PLACE_ROLES } from "@/lib/body-places";
import type { CatalogEntryOut, MentionRole } from "@/lib/types";

/** One eulogy under a place: its day, number, subject in the edition's language, the place as the edition prints it, its typology, and the place's roles in it. */
export interface PlaceLine {
  id: string;
  /** `<eulogy>@<qid>`: a eulogy is listed once under each place it names. */
  key: string;
  day: Day;
  entry: number | null;
  subject: string;
  printed: string | null;
  typology: string | null;
  /** What the place is to the eulogy (crmedr roles), in crmedr's order. */
  roles: MentionRole[];
}

export interface IndexPlace {
  qid: string;
  label: string;
  /** The label's language: the interface's, or English when it fell back; null when the heading is the QID. */
  labelLang: Locale | null;
  country: string;
  /** A place in several countries (PlaceInfo.countries). */
  countries?: string[];
  lines: PlaceLine[];
}

export interface IndexLetter {
  letter: string;
  places: IndexPlace[];
  /** Cross-references from a place's other printed names to its heading, by name. */
  see?: PlaceSee[];
}

/** A cross-reference from a place's other printed name to its heading: "Oświęcim → see Auschwitz". */
export interface PlaceSee {
  /** The name as the Latin prints it, in the nominative. */
  name: string;
  /** The heading's place. */
  qid: string;
  /** The heading's label. */
  target: string;
  /** The heading's language, as IndexPlace.labelLang. */
  targetLang: Locale | null;
  /** The heading's letter, whose page holds it. */
  letter: string;
}

export type PlacesEntry = { place: IndexPlace } | { see: PlaceSee };

/** A place heading's element id, which its cross-references link to. */
export function placeHeadingId(qid: string): string {
  return `pl-${qid.replace(/[^A-Za-z0-9_-]/g, "-")}`;
}

/** A letter's headings and cross-references in one order: by name, a heading before a cross-reference of the same name. */
export function placeLetterEntries(l: IndexLetter, locale: Locale): PlacesEntry[] {
  const collator = new Intl.Collator(locale, { sensitivity: "base" });
  const out: PlacesEntry[] = [];
  const see = l.see ?? [];
  let j = 0;
  for (const place of l.places) {
    while (j < see.length && collator.compare(see[j].name, place.label) < 0) out.push({ see: see[j++] });
    out.push({ place });
  }
  while (j < see.length) out.push({ see: see[j++] });
  return out;
}

export interface PlacesIndexData {
  letters: IndexLetter[];
  /** The eulogies the edition prints that have a place. */
  placed: number;
  /** The eulogies the edition prints. */
  printed: number;
  /** Lines per role over the whole index, in crmedr's role order, whatever role is chosen. */
  roles: [string, number][];
  /** The role the index is narrowed to, or null for every line. */
  role: string | null;
}

/** Which printed form of a place is the edition's own: the snapshot's forms come from these two editions' texts. */
const PRINTED_FORM: Record<string, "la" | "it"> = {
  martyrologium_romanum_2004: "la",
  martyrologium_romanum_2004_it_IT: "it",
};

/**
 * Whether the edition prints the eulogy's place: a place printed only in the Italian (no `la`) is in the
 * Italian edition's text alone, any other in every edition's.
 */
export function printedIn(pa: { la?: string }, edition: string): boolean {
  return pa.la !== undefined || PRINTED_FORM[edition] === "it";
}

/** Whether the edition prints the Italian forms of its places (the Italian 2004). */
export function printsItalian(edition: string): boolean {
  return PRINTED_FORM[edition] === "it";
}

/** The roles the edition states for the place: the Italian adds those of its places printed only in it. */
export function rolesIn(pa: { roles: MentionRole[]; rolesIt?: MentionRole[] }, edition: string): MentionRole[] {
  return PRINTED_FORM[edition] === "it" && pa.rolesIt?.length ? [...pa.roles, ...pa.rolesIt] : pa.roles;
}

/** A place's heading: its label in the interface language, else in English, else the gazetteer's, else its QID. */
export function placeLabel(place: PlaceInfo | PlaceSite, qid: string, locale: Locale): string {
  return place.labels?.[locale] || place.labels?.en || place.label || qid;
}

/** The language of `placeLabel`'s heading: the gazetteer's own label is English; a QID has none. */
export function placeLabelLang(place: PlaceInfo | PlaceSite, locale: Locale): Locale | null {
  if (place.labels?.[locale]) return locale;
  return place.labels?.en || place.label ? "en" : null;
}

/** Letters a heading can be filed under; modifier letters (the ʼ of "ʼs-Hertogenbosch") are not. */
const FILING = /[\p{Lu}\p{Ll}\p{Lt}\p{Lo}]/u;

/** The letter a heading is filed under: its first letter, accents folded, upper case; "#" when it starts with a digit or has no letter. */
export function headingLetter(label: string): string {
  const first = [...label.normalize("NFD").replace(/\p{M}/gu, "")].find((c) => FILING.test(c) || /\p{N}/u.test(c));
  return first && FILING.test(first) ? first.toUpperCase() : "#";
}

/** Calendar order: by day, then the unnumbered first on their day (as printed), then by number. */
export function compareLines(a: { day: Day; entry: number | null }, b: { day: Day; entry: number | null }): number {
  if (a.day.mm !== b.day.mm) return a.day.mm - b.day.mm;
  if (a.day.dd !== b.day.dd) return a.day.dd - b.day.dd;
  if (a.entry === b.entry) return 0;
  if (a.entry === null) return -1;
  if (b.entry === null) return 1;
  return a.entry - b.entry;
}

const AZ = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

/**
 * The letter a heading is filed under, by the same collator that sorts the headings: a Latin letter
 * the fold leaves whole (Đ, Ł, Æ) goes under the A–Z letter it sorts with (D, L, A).
 */
export function filingLetter(label: string, collator: Intl.Collator): string {
  const letter = headingLetter(label);
  if (letter === "#" || AZ.includes(letter) || !/\p{Script=Latin}/u.test(letter)) return letter;
  return [...AZ].reverse().find((l) => collator.compare(letter, l) >= 0) ?? letter;
}

/**
 * An edition's index of places: the eulogies it prints (its catalog's `present` entries with a
 * printed day) that have a place, grouped by place, the places sorted in the interface language and
 * filed by letter, each place's eulogies in calendar order, the unnumbered first on their day as
 * printed. A eulogy is listed under each place it names, with the place's roles there; with `role`, only
 * the lines that have it. `placed` and `printed` count the eulogies for the coverage note, whatever the role.
 */
export function placesIndex(
  catalog: CatalogEntryOut[],
  snap: PlacesSnapshot,
  edition: string,
  locale: Locale,
  role: string | null = null,
): PlacesIndexData {
  const form = PRINTED_FORM[edition];
  const byPlace = new Map<string, IndexPlace>();
  let printed = 0;
  let placed = 0;
  const roleCount = new Map<string, number>();
  for (const c of catalog) {
    const m = c.present !== false ? /^(\d{2})-(\d{2})$/.exec(c.day_printed ?? "") : null;
    if (!m) continue;
    printed++;
    const ep = snap.eulogies[c.id];
    const at = (ep?.places ?? []).filter((pa) => snap.places[pa.place] && printedIn(pa, edition));
    if (!ep || at.length === 0) continue;
    placed++;
    for (const pa of at) {
      const roles = rolesIn(pa, edition);
      for (const r of new Set(roles.map((x) => x.role))) roleCount.set(r, (roleCount.get(r) ?? 0) + 1);
      if (role && !roles.some((x) => x.role === role)) continue;
      const place = snap.places[pa.place];
      let p = byPlace.get(pa.place);
      if (!p) {
        p = { qid: pa.place, label: placeLabel(place, pa.place, locale), labelLang: placeLabelLang(place, locale), country: place.country, ...(place.countries ? { countries: place.countries } : {}), lines: [] };
        byPlace.set(pa.place, p);
      }
      p.lines.push({
        id: c.id,
        key: `${c.id}@${pa.place}`,
        day: { mm: Number(m[1]), dd: Number(m[2]) },
        entry: c.entry ?? null,
        subject: c.subject ?? c.id,
        printed: (form && pa[form]) || null,
        typology: ep.typology,
        roles,
      });
    }
  }
  const collator = new Intl.Collator(locale, { sensitivity: "base" });
  const places = [...byPlace.values()].sort((a, b) => collator.compare(a.label, b.label) || a.qid.localeCompare(b.qid));
  const letters: IndexLetter[] = [];
  const byLetter = new Map<string, IndexLetter>();
  for (const p of places) {
    p.lines.sort(compareLines);
    const letter = filingLetter(p.label, collator);
    let l = byLetter.get(letter);
    if (!l) {
      l = { letter, places: [] };
      byLetter.set(letter, l);
      letters.push(l);
    }
    l.places.push(p);
  }
  // Each other name the Latin prints for a place leads to its heading, unless it is the heading.
  const see: PlaceSee[] = [];
  for (const p of places) {
    for (const name of snap.places[p.qid]?.also ?? []) {
      if (collator.compare(name, p.label) === 0 || see.some((s) => s.qid === p.qid && collator.compare(s.name, name) === 0)) continue;
      see.push({ name, qid: p.qid, target: p.label, targetLang: p.labelLang, letter: filingLetter(p.label, collator) });
    }
  }
  see.sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.target, b.target));
  for (const s of see) {
    const letter = filingLetter(s.name, collator);
    let l = byLetter.get(letter);
    if (!l) {
      l = { letter, places: [] };
      byLetter.set(letter, l);
      letters.push(l);
    }
    (l.see ??= []).push(s);
  }
  // A letter made by cross-references alone goes in its place: letters sort by their first name.
  const first = (l: IndexLetter) =>
    [l.places[0]?.label, l.see?.[0]?.name].filter((n): n is string => !!n).sort(collator.compare)[0];
  letters.sort((a, b) => collator.compare(first(a), first(b)));
  const rank = (r: string) => (PLACE_ROLES as readonly string[]).indexOf(r) + 1 || PLACE_ROLES.length + 1;
  return { letters, placed, printed, role, roles: [...roleCount].sort(([a], [b]) => rank(a) - rank(b)) };
}
