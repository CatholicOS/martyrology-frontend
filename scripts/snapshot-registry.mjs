import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * @typedef {object} RegistryEntry
 * @property {string} id
 * @property {number} month
 * @property {number} day
 * @property {number|null} [entry]
 * @property {boolean} [asterisk]
 * @property {boolean} [deprecated]
 * @property {boolean} [unnumbered]
 * @property {string|null} [country]
 * @property {string|null} [attested_in]
 *
 * @typedef {object} SnapshotEntry
 * @property {boolean} deprecated
 * @property {number} month
 * @property {number} day
 * @property {number|null} entry
 * @property {boolean} asterisk
 * @property {boolean} unnumbered
 * @property {string|null} country
 * @property {string|null} attested_in
 * @property {{la: string, it: string, en: string}} subject
 * @property {{wikidata: string, kind: string}} [item] what a eulogy of no single person commemorates (crmedr data/eulogy_items.json)
 *
 * @param {{entries: RegistryEntry[]}} registry
 * @param {Record<string, string>} la
 * @param {Record<string, string>} it
 * @param {Record<string, string>} en
 * @returns {Record<string, SnapshotEntry>}
 */
export function buildSnapshot(registry, la, it, en) {
  /** @type {Record<string, SnapshotEntry>} */
  const out = {};
  for (const e of registry.entries) {
    out[e.id] = {
      deprecated: Boolean(e.deprecated),
      month: e.month, day: e.day,
      entry: e.entry ?? null,
      asterisk: Boolean(e.asterisk),
      unnumbered: Boolean(e.unnumbered),
      country: e.country ?? null,
      attested_in: e.attested_in ?? null,
      subject: { la: la[e.id] ?? "", it: it[e.id] ?? "", en: en[e.id] ?? "" },
      ...(e.item ? { item: { wikidata: e.item.wikidata, kind: e.item.kind } } : {}),
    };
  }
  return out;
}

/**
 * @typedef {object} Misprint
 * @property {string} id
 * @property {string} edition
 * @property {string} printed
 * @property {string} intended
 *
 * Keep what the reader needs to footnote a misprint (crmedr's `verified` is curation metadata).
 * @param {{misprints: (Misprint & {verified?: string})[]}} doc
 * @returns {Misprint[]}
 */
export function buildMisprints(doc) {
  return doc.misprints.map(({ id, edition, footnote, printed, intended }) =>
    ({ id, edition, ...(footnote ? { footnote } : {}), printed, intended }));
}

/**
 * The curators' notes on registry entries, by id: editorial remarks that are not part of any
 * printed text, shown in the reader alongside the canonical ids. `note` (crmedr's `note`) is about
 * the eulogy and shows with every edition; `editions` (crmedr's `edition_notes`) is about one
 * edition's text (a mistranslation, a misprint) and shows with that edition only.
 * @param {{entries: (RegistryEntry & {note?: string|null, edition_notes?: Record<string, string>})[]}} registry
 * @returns {Record<string, {note?: string, editions?: Record<string, string>}>}
 */
export function buildNotes(registry) {
  /** @type {Record<string, {note?: string, editions?: Record<string, string>}>} */
  const out = {};
  for (const e of registry.entries) {
    const editions = e.edition_notes && Object.keys(e.edition_notes).length ? e.edition_notes : undefined;
    if (!e.note && !editions) continue;
    out[e.id] = { ...(e.note ? { note: e.note } : {}), ...(editions ? { editions } : {}) };
  }
  return out;
}

/**
 * @typedef {{role: string, la?: string, it?: string, source?: string, person?: string, n?: number}} StatedPlace
 * @typedef {{wikidata?: string|null, label?: string, country?: string|null, countries?: string[], sites?: string[], status: string}} GazetteerPlace
 */

/**
 * A eulogy's stated places that the gazetteer resolves to a Wikidata item: one per item, in the
 * order crmedr states them (the opening place first), its first printed forms, and every stated
 * role on it, with whose role it is when the eulogy says. A place printed only in the Italian (no `la`,
 * crmedr #310) is the Italian edition's alone: an item stated both ways takes its Latin form from any
 * Latin statement, and the roles only its Italian-only statements give go in `rolesIt`.
 * A phrase crmedr resolves per eulogy (data/gazetteer_scoped.json) is keyed "<phrase>@<eulogy ID>";
 * its per-eulogy entry wins over a plain one (crmedr gazetteer_text.lookup). A place printed only in
 * the Italian (no `la`, crmedr #310) is resolved by its Italian in the gazetteer's `places_it`.
 * @param {StatedPlace[]} stated
 * @param {{places: Record<string, GazetteerPlace>, places_it?: Record<string, GazetteerPlace>}} gazetteerDoc
 * @param {string} eulogy the eulogy's ID
 */
function resolvedPlaces(stated, gazetteerDoc, eulogy) {
  /** @typedef {{role: string, name?: string, n?: number}} Role */
  /** @type {Map<string, {place: string, la?: string, it?: string, roles: Role[], rolesIt: Role[], g: GazetteerPlace}>} */
  const out = new Map();
  for (const s of stated) {
    const [gazetteer, phrase] = s.la !== undefined ? [gazetteerDoc.places, s.la] : [gazetteerDoc.places_it ?? {}, s.it];
    const g = gazetteer[`${phrase}@${eulogy}`] ?? gazetteer[phrase ?? ""];
    if (!g?.wikidata) continue;
    const role = { role: s.role, ...(s.person ? { name: s.person } : {}), ...(s.person && s.n ? { n: s.n } : {}) };
    // Two printed forms of one place can state the same role: it is listed once.
    const same = (r) => r.role === role.role && r.name === role.name && r.n === role.n;
    const latin = s.la !== undefined;
    let hit = out.get(g.wikidata);
    if (!hit) {
      hit = { place: g.wikidata, roles: [], rolesIt: [], g };
      out.set(g.wikidata, hit);
    }
    if (latin && hit.la === undefined) {
      // The first Latin statement: the roles so far were the Italian edition's alone.
      hit.la = s.la;
      hit.rolesIt = hit.roles;
      hit.roles = [];
    }
    if (hit.it === undefined && s.it) hit.it = s.it;
    if (latin || hit.la === undefined) {
      if (!hit.roles.some(same)) hit.roles.push(role);
      hit.rolesIt = hit.rolesIt.filter((r) => !same(r));
    } else if (!hit.roles.some(same) && !hit.rolesIt.some(same)) hit.rolesIt.push(role);
  }
  return [...out.values()];
}

/**
 * The Wikidata items the eulogies' places resolve to, for the coordinates query.
 * @param {{places: Record<string, StatedPlace[]>}} placesDoc
 * @param {{places: Record<string, GazetteerPlace>, places_it?: Record<string, GazetteerPlace>}} gazetteerDoc
 * @returns {string[]}
 */
export function resolvedQids(placesDoc, gazetteerDoc) {
  /** @type {Set<string>} */
  const qids = new Set();
  for (const [id, stated] of Object.entries(placesDoc.places)) {
    for (const hit of resolvedPlaces(stated, gazetteerDoc, id)) {
      qids.add(hit.place);
      // A disputed place's possible sites: the map shows them, so their coordinates and labels are queried too.
      for (const site of hit.g.sites ?? []) qids.add(site);
    }
  }
  return [...qids].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}

/**
 * The places of the map and of the index: each current eulogy's places (those it states that the
 * gazetteer resolves, the opening place first) with their roles, as the Latin 2004 and the Italian
 * print them, its typology, and each place's
 * label, its labels in the interface languages, modern country and coordinates (null when Wikidata
 * has none: the index lists the place, the map leaves it out).
 * @param {{places: Record<string, StatedPlace[]>}} placesDoc crmedr data/places.json (curated places included)
 * @param {{places: Record<string, GazetteerPlace>, places_it?: Record<string, GazetteerPlace>}} gazetteerDoc crmedr data/gazetteer.json
 * @param {{typology: Record<string, string>}} typologyDoc crmedr data/typology.json
 * @param {Record<string, [number, number]>} coords [lat, lon] by QID
 * @param {Record<string, Record<string, string>>} [labels] Wikidata labels by QID, then language
 * @param {Record<string, string[] | string>} [variants] crmedr data/places_variants_curated.json: a place's printed names by QID ("$" keys are comments)
 */
export function buildPlaces(placesDoc, gazetteerDoc, typologyDoc, coords, labels = {}, variants = {}) {
  /** @type {Record<string, {label: string, country: string, countries?: string[], coords: [number, number] | null, labels?: Record<string, string>, also?: string[], sites?: {place: string, label: string, labels?: Record<string, string>, coords: [number, number]}[]}>} */
  const places = {};
  // In LABEL_LANGS order: Wikidata answers in any order, which would reorder the snapshot on every run.
  // A language without a label of its own takes the item's multilingual ("mul") one, as on Wikidata.
  /** @param {string} qid */
  const labelsOf = (qid) => (labels[qid] ? { labels: Object.fromEntries(LABEL_LANGS.flatMap((l) => {
    const label = labels[qid][l] ?? labels[qid].mul;
    return label ? [[l, label]] : [];
  })) } : {});
  /** @type {Record<string, {typology: string|null, places: {place: string, la?: string, it?: string, roles: {role: string, name?: string, n?: number}[], rolesIt?: {role: string, name?: string, n?: number}[]}[]}>} */
  const eulogies = {};
  for (const [id, stated] of Object.entries(placesDoc.places)) {
    const hits = resolvedPlaces(stated, gazetteerDoc, id);
    if (hits.length === 0) continue;
    for (const hit of hits) {
      places[hit.place] ??= {
        label: hit.g.label ?? hit.place,
        country: hit.g.country ?? "",
        // A place in several countries (Frisia): country is "" and these are its countries.
        ...(hit.g.countries?.length ? { countries: hit.g.countries } : {}),
        coords: coords[hit.place] ?? null,
        ...labelsOf(hit.place),
        // A place whose site is disputed (Emmaus): its proposed sites that have coordinates, for the map.
        ...(hit.g.sites?.length ? { sites: hit.g.sites.flatMap((q) => (coords[q] ? [{
          place: q,
          label: labels[q]?.en ?? labels[q]?.mul ?? q,
          ...labelsOf(q),
          coords: coords[q],
        }] : [])) } : {}),
      };
    }
    eulogies[id] = {
      typology: typologyDoc.typology[id] ?? null,
      places: hits.map((h) => ({
        place: h.place,
        ...(h.la !== undefined ? { la: h.la } : {}),
        ...(h.it ? { it: h.it } : {}),
        roles: h.roles,
        ...(h.rolesIt.length ? { rolesIt: h.rolesIt } : {}),
      })),
    };
  }
  // The names the Latin prints for a place ("Oświęcim seu Auschwitz"), for the index's cross-references.
  for (const [qid, names] of Object.entries(variants)) {
    if (!qid.startsWith("$") && places[qid] && Array.isArray(names)) places[qid].also = names;
  }
  return { places, eulogies };
}

/**
 * Wikidata's WKT literal "Point(lon lat)" as Leaflet's [lat, lon]; null for anything else
 * (a coordinate on another globe carries an IRI prefix).
 * @param {string} wkt
 * @returns {[number, number] | null}
 */
export function parseWktPoint(wkt) {
  // Blazegraph (WDQS v1) writes Point(…); QLever (WDQS v2) writes POINT(…), to 6 decimals.
  const m = /^Point\((-?[\d.]+) (-?[\d.]+)\)$/i.exec(wkt);
  return m ? [Number(m[2]), Number(m[1])] : null;
}

// WDQS v2 (QLever), live since 23 November 2026; v1 (https://query.wikidata.org/sparql) stays
// until 30 June 2027. WDQS_ENDPOINT overrides it.
const SPARQL = process.env.WDQS_ENDPOINT || "https://query-next.wikidata.org/sparql";
/** Declared in every query, so a query runs unchanged on either backend (v1 Blazegraph, v2 QLever). */
export const PREFIXES = [
  "PREFIX wd: <http://www.wikidata.org/entity/>",
  "PREFIX wdt: <http://www.wikidata.org/prop/direct/>",
  "PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>",
].join("\n") + "\n";
const USER_AGENT = "martyrology-frontend snapshot (https://github.com/CatholicOS/martyrology-frontend)";

/**
 * The SPARQL query for the coordinate location (P625) of `qids`, one per item.
 * @param {string[]} qids
 */
export function coordsQuery(qids) {
  const values = qids.map((q) => `wd:${q}`).join(" ");
  return `${PREFIXES}SELECT ?item (SAMPLE(?c) AS ?coord) WHERE { VALUES ?item { ${values} } ?item wdt:P625 ?c } GROUP BY ?item`;
}

/**
 * [lat, lon] by QID from Wikidata's coordinate location (P625), a few hundred items per query.
 * @param {string[]} qids
 * @returns {Promise<Record<string, [number, number]>>}
 */
export async function fetchCoords(qids) {
  /** @type {Record<string, [number, number]>} */
  const out = {};
  for (let i = 0; i < qids.length; i += 300) {
    const query = coordsQuery(qids.slice(i, i + 300));
    const res = await fetch(SPARQL, {
      method: "POST",
      headers: {
        accept: "application/sparql-results+json",
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": USER_AGENT,
      },
      body: new URLSearchParams({ query }),
    });
    if (!res.ok) throw new Error(`Wikidata SPARQL ${res.status}`);
    const body = await res.json();
    for (const b of body.results.bindings) {
      const qid = b.item.value.split("/").pop();
      const point = parseWktPoint(b.coord.value);
      if (point) out[qid] = point;
    }
  }
  return out;
}

/** The interface languages, whose Wikidata labels head the index of places. */
export const LABEL_LANGS = ["en", "it", "fr", "de", "es", "pt"];

/**
 * The SPARQL query for the labels of `qids` in the interface languages, and the multilingual
 * ("mul") label that stands for any language without its own.
 * @param {string[]} qids
 */
export function labelsQuery(qids) {
  const values = qids.map((q) => `wd:${q}`).join(" ");
  const langs = [...LABEL_LANGS, "mul"].map((l) => `"${l}"`).join(", ");
  return `${PREFIXES}SELECT ?item ?label WHERE { VALUES ?item { ${values} } ?item rdfs:label ?label FILTER(LANG(?label) IN (${langs})) }`;
}

/**
 * Each item's label by language, from Wikidata, a few hundred items per query.
 * @param {string[]} qids
 * @returns {Promise<Record<string, Record<string, string>>>}
 */
export async function fetchLabels(qids) {
  /** @type {Record<string, Record<string, string>>} */
  const out = {};
  for (let i = 0; i < qids.length; i += 300) {
    const res = await fetch(SPARQL, {
      method: "POST",
      headers: {
        accept: "application/sparql-results+json",
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": USER_AGENT,
      },
      body: new URLSearchParams({ query: labelsQuery(qids.slice(i, i + 300)) }),
    });
    if (!res.ok) throw new Error(`Wikidata SPARQL ${res.status}`);
    const body = await res.json();
    for (const b of body.results.bindings) {
      const qid = b.item.value.split("/").pop();
      (out[qid] ??= {})[b.label["xml:lang"]] = b.label.value;
    }
  }
  return out;
}

/**
 * The places' coordinates and labels from Wikidata, each query falling back on its own to the
 * previous snapshot's when it fails (offline, rate-limited), so one failure keeps the other's fresh data.
 * @param {string[]} qids
 * @param {() => {places: Record<string, {coords: [number, number] | null, labels?: Record<string, string>}>}} readPrevious
 * @param {{coords: typeof fetchCoords, labels: typeof fetchLabels}} [fetchers]
 * @returns {Promise<{coords: Record<string, [number, number]>, labels: Record<string, Record<string, string>>}>}
 */
export async function fetchPlaceData(qids, readPrevious, fetchers = { coords: fetchCoords, labels: fetchLabels }) {
  /** @type {ReturnType<typeof readPrevious> | undefined} */
  let prev;
  const previous = () => (prev ??= readPrevious()).places;
  /**
   * @template T
   * @param {string} what
   * @param {() => Promise<T>} fresh
   * @param {() => T} old
   * @returns {Promise<T>}
   */
  const orPrevious = async (what, fresh, old) => {
    try {
      return await fresh();
    } catch (err) {
      console.warn(`Wikidata ${what} unavailable (${err instanceof Error ? err.message : err}); reusing the previous snapshot's`);
      return old();
    }
  };
  const coords = await orPrevious("coordinates", () => fetchers.coords(qids), () =>
    Object.fromEntries(Object.entries(previous()).flatMap(([q, p]) => (p.coords ? [[q, p.coords]] : []))));
  const labels = await orPrevious("labels", () => fetchers.labels(qids), () =>
    Object.fromEntries(Object.entries(previous()).flatMap(([q, p]) => (p.labels ? [[q, p.labels]] : []))));
  return { coords, labels };
}

/** crmedr's decisions that identify a person: an `unresolved` one, or any other, carries no QID here. */
const IDENTIFIED = new Set(["auto", "reviewed"]);

/**
 * The QIDs crmedr decided for the persons (auto and reviewed), sorted.
 * @param {{editions: Record<string, Record<string, {name: string}[]>>}} personsDoc crmedr data/persons.json
 * @param {{persons: Record<string, Record<string, {wikidata: string|null, status: string}>>}} itemsDoc crmedr data/person_items.json
 */
export function personQids(personsDoc, itemsDoc) {
  const qids = new Set();
  for (const persons of Object.values(itemsDoc.persons))
    for (const e of Object.values(persons)) if (e.wikidata && IDENTIFIED.has(e.status)) qids.add(e.wikidata);
  return [...qids].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}

/**
 * The persons an edition's marks name, by eulogy, each once (by Latin name and n), where first marked: for an
 * edition crmedr lists no persons for, whose marks carry the Latin persons' names (the Italian 2004).
 * @param {Record<string, {kind: string, where: unknown, name?: string|null, n?: number, role?: string|null, others?: {name: string, n?: number}[]}[]>} byId
 */
function personsFromMarks(byId) {
  /** @type {Record<string, {name: string, n?: number, where: unknown, role?: string}[]>} */
  const out = {};
  for (const [id, marks] of Object.entries(byId)) {
    const seen = new Set();
    const persons = [];
    for (const m of marks) {
      if (m.kind !== "person" || !m.name) continue;
      for (const p of [{ name: m.name, n: m.n }, ...(m.others ?? [])]) {
        const key = `${p.name}#${p.n ?? 1}`;
        if (seen.has(key)) continue;
        seen.add(key);
        // crmedr's role is the mark's: every person a mentioned mark names is mentioned.
        persons.push({ name: p.name, ...(p.n ? { n: p.n } : {}), where: m.where, ...(m.role === "mentioned" ? { role: m.role } : {}) });
      }
    }
    if (persons.length) out[id] = persons;
  }
  return out;
}

/**
 * The index of names' data: each edition's persons by eulogy, with the QID crmedr decided (auto or
 * reviewed) and crmedr's role "mentioned" for one the eulogy only mentions, and each QID's labels in the interface languages, in LABEL_LANGS order. An edition crmedr lists no
 * persons for gets them from its marks (`mentionsDoc`, crmedr data/mentions.json).
 * @param {{editions: Record<string, Record<string, {name: string, n?: number, also?: string[], where: unknown, role?: string}[]>>}} personsDoc
 * @param {{persons: Record<string, Record<string, {wikidata: string|null, status: string}>>}} itemsDoc
 * @param {Record<string, Record<string, string>>} [labels]
 * @param {{editions: Record<string, Record<string, any[]>>}} [mentionsDoc]
 */
export function buildPersons(personsDoc, itemsDoc, labels = {}, mentionsDoc = { editions: {} }) {
  /** @type {Record<string, Record<string, {name: string, n?: number, also?: string[], where: unknown, wikidata?: string, role?: string}[]>>} */
  const editions = {};
  const used = new Set();
  const listed = { ...personsDoc.editions };
  for (const [edition, byId] of Object.entries(mentionsDoc.editions)) {
    if (listed[edition]) continue;
    const marked = personsFromMarks(byId);
    if (Object.keys(marked).length) listed[edition] = marked;
  }
  for (const [edition, byId] of Object.entries(listed)) {
    editions[edition] = {};
    for (const [id, persons] of Object.entries(byId)) {
      editions[edition][id] = persons.map((p) => {
        // crmedr keys the nth person of a name the eulogy repeats as "name#n".
        const e = itemsDoc.persons[id]?.[p.n ? `${p.name}#${p.n}` : p.name];
        const qid = e && IDENTIFIED.has(e.status) ? e.wikidata : null;
        if (qid) used.add(qid);
        return {
          name: p.name, ...(p.n ? { n: p.n } : {}), ...(p.also?.length ? { also: p.also } : {}),
          where: p.where, ...(qid ? { wikidata: qid } : {}), ...(p.role === "mentioned" ? { role: p.role } : {}),
        };
      });
    }
  }
  /** @type {Record<string, Record<string, string>>} */
  const ordered = {};
  for (const qid of [...used].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))) {
    const l = labels[qid];
    if (l) ordered[qid] = Object.fromEntries(LABEL_LANGS.flatMap((lang) => (lang in l ? [[lang, l[lang]]] : [])));
  }
  return { editions, labels: ordered };
}

/**
 * The persons' labels from Wikidata, or, when it cannot be asked, the previous snapshot's.
 * @param {string[]} qids
 * @param {() => {labels: Record<string, Record<string, string>>}} readPrevious
 * @param {typeof fetchLabels} [fetch]
 */
export async function fetchPersonLabels(qids, readPrevious, fetch = fetchLabels) {
  try {
    return await fetch(qids);
  } catch (err) {
    console.warn(`Wikidata labels unavailable (${err instanceof Error ? err.message : err}); reusing the previous persons snapshot's`);
    return readPrevious().labels;
  }
}

/**
 * @typedef {{year: number, precision: "year"|"decade"|"century", circa: boolean}} WikidataDate
 * @typedef {{description?: Record<string, string>, born?: WikidataDate|null, died?: WikidataDate|null, image?: object|null, wikipedia?: Record<string, string>}} DetailsEntry
 *
 * The popups' details of the persons the eulogies name (crmedr data/person_details.json: descriptions, dates,
 * Commons image with its credit, Wikipedia titles), for the QIDs the persons snapshot links to; descriptions
 * and titles in LABEL_LANGS order, other languages left out; the dates passed through as crmedr writes them;
 * the file's "$" keys ("$comment") skipped.
 * @param {Record<string, DetailsEntry | string>} detailsDoc the QIDs' entries, and the "$" keys' notes
 * @param {string[]} qids
 */
export function buildPersonDetails(detailsDoc, qids) {
  /** @param {Record<string, string> | undefined} o */
  const pick = (o) => Object.fromEntries(LABEL_LANGS.flatMap((l) => (o?.[l] ? [[l, o[l]]] : [])));
  /** @type {Record<string, {description: Record<string, string>, born: WikidataDate|null, died: WikidataDate|null, image: object|null, wikipedia: Record<string, string>}>} */
  const out = {};
  for (const q of qids) {
    // crmedr's file carries a "$comment" (and may carry other "$" keys) beside the QIDs.
    if (q.startsWith("$")) continue;
    const d = detailsDoc[q];
    if (!d || typeof d === "string") continue;
    out[q] = { description: pick(d.description), born: d.born ?? null, died: d.died ?? null, image: d.image ?? null, wikipedia: pick(d.wikipedia) };
  }
  return out;
}

/**
 * crmedr's event details (data/event_details.json) for the event popups, by QID: the label in Latin and the
 * interface languages, the description and Wikipedia title in the interface languages, the dates and the place it
 * was held (a QID), as crmedr writes them.
 * @param {Record<string, any>} eventsDoc
 */
export function buildEventDetails(eventsDoc) {
  /** @param {Record<string, string> | undefined} o @param {string[]} langs */
  const pick = (o, langs) => Object.fromEntries(langs.flatMap((l) => (o?.[l] ? [[l, o[l]]] : [])));
  /** @type {Record<string, {label: Record<string, string>, description: Record<string, string>, start: WikidataDate|null, end: WikidataDate|null, place: string|null, wikipedia: Record<string, string>}>} */
  const out = {};
  for (const [q, d] of Object.entries(eventsDoc)) {
    // crmedr's file carries a "$comment" beside the QIDs.
    if (q.startsWith("$") || !d || typeof d === "string") continue;
    out[q] = {
      label: pick(d.label, ["la", ...LABEL_LANGS]), description: pick(d.description, LABEL_LANGS),
      start: d.start ?? null, end: d.end ?? null, place: d.place ?? null, wikipedia: pick(d.wikipedia, LABEL_LANGS),
    };
  }
  return out;
}

async function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const crmedr = process.argv[2] ?? join(here, "..", "..", "crmedr");
  const registry = JSON.parse(readFileSync(join(crmedr, "data", "martyrology_ids.json"), "utf8"));
  const la = JSON.parse(readFileSync(join(crmedr, "i18n", "la.json"), "utf8"));
  const it = JSON.parse(readFileSync(join(crmedr, "i18n", "it.json"), "utf8"));
  const en = JSON.parse(readFileSync(join(crmedr, "i18n", "en.json"), "utf8"));
  const snap = buildSnapshot(registry, la, it, en);
  const dest = join(here, "..", "data", "registry-snapshot.json");
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, JSON.stringify(snap) + "\n");
  console.log(`wrote ${dest}: ${Object.keys(snap).length} ids`);
  const misprints = buildMisprints(JSON.parse(readFileSync(join(crmedr, "data", "misprints.json"), "utf8")));
  const misprintsDest = join(here, "..", "data", "misprints-snapshot.json");
  writeFileSync(misprintsDest, JSON.stringify(misprints, null, 2) + "\n");
  console.log(`wrote ${misprintsDest}: ${misprints.length} misprints`);
  const notes = buildNotes(registry);
  const notesDest = join(here, "..", "data", "notes-snapshot.json");
  writeFileSync(notesDest, JSON.stringify(notes, null, 2) + "\n");
  console.log(`wrote ${notesDest}: ${Object.keys(notes).length} notes`);
  const placesDoc = JSON.parse(readFileSync(join(crmedr, "data", "places.json"), "utf8"));
  const gazetteerDoc = JSON.parse(readFileSync(join(crmedr, "data", "gazetteer.json"), "utf8"));
  const typologyDoc = JSON.parse(readFileSync(join(crmedr, "data", "typology.json"), "utf8"));
  const qids = resolvedQids(placesDoc, gazetteerDoc);
  const placesDest = join(here, "..", "data", "places-snapshot.json");
  const { coords, labels } = await fetchPlaceData(qids, () => JSON.parse(readFileSync(placesDest, "utf8")));
  const missing = qids.filter((q) => !coords[q]);
  if (missing.length) console.log(`no coordinates on Wikidata for ${missing.length} places (in the index, not on the map): ${missing.join(" ")}`);
  const variantsPath = join(crmedr, "data", "places_variants_curated.json");
  const variants = existsSync(variantsPath) ? JSON.parse(readFileSync(variantsPath, "utf8")) : {};
  const places = buildPlaces(placesDoc, gazetteerDoc, typologyDoc, coords, labels, variants);
  const unlabelled = Object.entries(places.places).filter(([q, p]) => p.label === q && !p.labels).map(([q]) => q);
  if (unlabelled.length) console.log(`no label for ${unlabelled.length} places (the index heads them with the QID): ${unlabelled.join(" ")}`);
  writeFileSync(placesDest, JSON.stringify(places) + "\n");
  console.log(`wrote ${placesDest}: ${Object.keys(places.eulogies).length} eulogies at ${Object.keys(places.places).length} places`);
  const personsDoc = JSON.parse(readFileSync(join(crmedr, "data", "persons.json"), "utf8"));
  const itemsDoc = JSON.parse(readFileSync(join(crmedr, "data", "person_items.json"), "utf8"));
  const personsDest = join(here, "..", "data", "persons-snapshot.json");
  const personLabels = await fetchPersonLabels(personQids(personsDoc, itemsDoc), () => JSON.parse(readFileSync(personsDest, "utf8")));
  // The Italian 2004's persons come from its marks, which carry the Latin persons' names.
  const mentionsDoc = JSON.parse(readFileSync(join(crmedr, "data", "mentions.json"), "utf8"));
  const persons = buildPersons(personsDoc, itemsDoc, personLabels, mentionsDoc);
  writeFileSync(personsDest, JSON.stringify(persons) + "\n");
  // The editions with persons, apart: client components link to the index of names from it.
  writeFileSync(join(here, "..", "data", "persons-editions.json"), JSON.stringify(Object.keys(persons.editions)) + "\n");
  const count = Object.values(persons.editions).reduce((n, byId) => n + Object.values(byId).reduce((m, ps) => m + ps.length, 0), 0);
  console.log(`wrote ${personsDest}: ${count} persons, ${Object.keys(persons.labels).length} labelled items`);

  // The person popups' details: crmedr builds them from Wikidata (descriptions, years, portrait, Wikipedia).
  const detailsPath = join(crmedr, "data", "person_details.json");
  const detailsDoc = existsSync(detailsPath) ? JSON.parse(readFileSync(detailsPath, "utf8")) : {};
  if (!existsSync(detailsPath)) console.log(`no ${detailsPath} yet: the person popups show names only`);
  const details = buildPersonDetails(detailsDoc, personQids(personsDoc, itemsDoc));
  const detailsDest = join(here, "..", "data", "person-details-snapshot.json");
  writeFileSync(detailsDest, JSON.stringify(details) + "\n");
  console.log(`wrote ${detailsDest}: ${Object.keys(details).length} persons with details`);

  // The event popups' details (councils, synods): crmedr builds them from Wikidata too.
  const eventsPath = join(crmedr, "data", "event_details.json");
  const events = buildEventDetails(existsSync(eventsPath) ? JSON.parse(readFileSync(eventsPath, "utf8")) : {});
  if (!existsSync(eventsPath)) console.log(`no ${eventsPath} yet: the event popups show the printed words only`);
  const eventsDest = join(here, "..", "data", "event-details-snapshot.json");
  writeFileSync(eventsDest, JSON.stringify(events) + "\n");
  console.log(`wrote ${eventsDest}: ${Object.keys(events).length} events`);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
