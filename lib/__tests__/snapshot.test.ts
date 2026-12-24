import { describe, it, expect, vi } from "vitest";
import { buildEventDetails, buildMisprints, buildNotes, buildPersonDetails, buildPersons, buildPlaces, buildSnapshot, coordsQuery, fetchPersonLabels, fetchPlaceData, labelsQuery, parseWktPoint, personQids, resolvedQids } from "@/scripts/snapshot-registry.mjs";

const registry = { entries: [
  { id: "mr:0104-titus", month: 1, day: 4, entry: 2, asterisk: false, country: "GR" },
  { id: "mr:0101-circumcisio-domini", month: 1, day: 1, entry: 1, deprecated: true, attested_in: "martyrologium_romanum_1749", country: null, unnumbered: true },
]};
const la = { "mr:0104-titus": "Sanctus Titus", "mr:0101-circumcisio-domini": "Circumcisio Domini" };
const itSubj = { "mr:0104-titus": "", "mr:0101-circumcisio-domini": "" };
const en = { "mr:0104-titus": "Saint Titus", "mr:0101-circumcisio-domini": "" };

describe("buildSnapshot", () => {
  it("merges registry + i18n into per-id entries", () => {
    const snap = buildSnapshot(registry, la, itSubj, en);
    expect(snap["mr:0104-titus"]).toEqual({
      deprecated: false, month: 1, day: 4, entry: 2, asterisk: false, unnumbered: false,
      country: "GR", attested_in: null, subject: { la: "Sanctus Titus", it: "", en: "Saint Titus" },
    });
    expect(snap["mr:0101-circumcisio-domini"].deprecated).toBe(true);
    expect(snap["mr:0101-circumcisio-domini"].attested_in).toBe("martyrologium_romanum_1749");
  });

  it("copies a eulogy's item, and leaves the key out when it has none", () => {
    const withItem = { entries: [{ ...registry.entries[0], item: { wikidata: "Q85977003", kind: "group" } }, registry.entries[1]] };
    const snap = buildSnapshot(withItem, la, itSubj, en);
    expect(snap["mr:0104-titus"].item).toEqual({ wikidata: "Q85977003", kind: "group" });
    expect("item" in snap["mr:0101-circumcisio-domini"]).toBe(false);
  });
});

describe("buildMisprints", () => {
  it("keeps id, edition, printed and intended, dropping curation metadata", () => {
    const doc = { misprints: [
      { id: "mr:0305-phoca", edition: "martyrologium_romanum_2004_it_IT", printed: "nell’odiena", intended: "nell’odierna", verified: "print" },
    ] };
    expect(buildMisprints(doc)).toEqual([
      { id: "mr:0305-phoca", edition: "martyrologium_romanum_2004_it_IT", printed: "nell’odiena", intended: "nell’odierna" },
    ]);
  });

  it("keeps the footnote a misprint is in", () => {
    const doc = { misprints: [
      { id: "mr:0801-x", edition: "martyrologium_romanum_2004_it_IT", footnote: 1, printed: "e maria", intended: "e Maria", verified: "print" },
    ] };
    expect(buildMisprints(doc)).toEqual([
      { id: "mr:0801-x", edition: "martyrologium_romanum_2004_it_IT", footnote: 1, printed: "e maria", intended: "e Maria" },
    ]);
  });
});

describe("buildNotes", () => {
  it("keeps the curators' notes by id, skipping entries without one", () => {
    const doc = { entries: [
      { id: "mr:0220-eleutherius-et-socii", month: 2, day: 20, note: "Probably mr:0218-sadoth-et-socii." },
      { id: "mr:0104-titus", month: 1, day: 4, note: null },
      { id: "mr:0101-basilius", month: 1, day: 1 },
    ] };
    expect(buildNotes(doc)).toEqual({ "mr:0220-eleutherius-et-socii": { note: "Probably mr:0218-sadoth-et-socii." } });
  });

  it("keeps the notes on one edition's text apart, by edition", () => {
    const doc = { entries: [
      { id: "mr:0625-prosperus", month: 6, day: 25,
        edition_notes: { martyrologium_romanum_1914_en_unofficial: "Riez.", martyrologium_romanum_1749: "Conflated." } },
      { id: "mr:1003-candida", month: 10, day: 3, note: "Candidus.", edition_notes: {} as Record<string, string> },
    ] };
    expect(buildNotes(doc)).toEqual({
      "mr:0625-prosperus": { editions: { martyrologium_romanum_1914_en_unofficial: "Riez.", martyrologium_romanum_1749: "Conflated." } },
      "mr:1003-candida": { note: "Candidus." },
    });
  });
});

describe("buildPlaces", () => {
  const placesDoc = { places: {
    "mr:0101-almachius": [{ role: "death", la: "Romæ", it: "A Roma", source: "lead" }],
    "mr:0102-x": [
      { role: "death", la: "Nusquam", source: "lead" },
      { role: "burial", la: "Mediolani", source: "lead" },
    ],
    "mr:0103-y": [{ role: "death", la: "Nusquam", source: "lead" }],
    "mr:0104-z": [{ role: "death", la: "Insula", source: "lead" }],
  } };
  const gazetteerDoc = { places: {
    "Romæ": { wikidata: "Q220", label: "Rome", country: "IT", status: "auto" },
    "Mediolani": { wikidata: "Q490", label: "Milan", country: "IT", status: "reviewed" },
    "Insula": { wikidata: "Q999", label: "Island", country: "GR", status: "reviewed" },
  } };
  const typologyDoc = { typology: { "mr:0101-almachius": "dies_natalis", "mr:0102-x": "depositio", "mr:0104-z": "dies_natalis" } };
  const coords = { Q220: [41.893, 12.483] as [number, number], Q490: [45.464, 9.19] as [number, number] };

  it("keeps a place's several countries, and none for a macro-area", () => {
    const docs = { places: { "mr:0605-b": [{ role: "death", la: "Frísia", source: "lead" }, { role: "cult", la: "Oriénte", source: "body" }] } };
    const gaz = { places: {
      "Frísia": { wikidata: "Q165111", label: "Frisia", country: null, countries: ["NL", "DE"], status: "reviewed" },
      "Oriénte": { wikidata: "Q205653", label: "Orient", country: null, status: "reviewed" },
    } };
    const { places } = buildPlaces(docs, gaz, { typology: {} }, {});
    expect(places.Q165111).toMatchObject({ country: "", countries: ["NL", "DE"] });
    expect(places.Q205653.country).toBe("");
    expect(places.Q205653).not.toHaveProperty("countries");
  });

  it("gives a place whose site is disputed its possible sites, with their coordinates and labels", () => {
    // Emmaus: the biblical place's item, and the curated items of its proposed sites.
    const docs = { places: { "mr:0925-cleopha": [{ role: "residence", la: "castéllo Emmaus", source: "curated" }] } };
    const gaz = { places: {
      "castéllo Emmaus": { wikidata: "Q165887", label: "Emmaus", country: null, countries: ["IL", "PS"], sites: ["Q847246", "Q335023", "Q9"], status: "reviewed" },
    } };
    const coords = { Q165887: [31.84, 34.99] as [number, number], Q847246: [31.84, 34.99] as [number, number], Q335023: [31.80, 35.11] as [number, number] };
    const labels = { Q847246: { en: "Emmaus Nicopolis" }, Q335023: { en: "Abu Ghosh", it: "Abu Gosh" } };
    const { places } = buildPlaces(docs, gaz, { typology: {} }, coords, labels);
    // A site without coordinates (Q9) is left out: it could not be shown.
    expect(places.Q165887.sites).toEqual([
      { place: "Q847246", label: "Emmaus Nicopolis", labels: { en: "Emmaus Nicopolis" }, coords: [31.84, 34.99] },
      { place: "Q335023", label: "Abu Ghosh", labels: { en: "Abu Ghosh", it: "Abu Gosh" }, coords: [31.80, 35.11] },
    ]);
    expect(resolvedQids(docs, gaz)).toEqual(["Q9", "Q165887", "Q335023", "Q847246"]);
    expect(buildPlaces(placesDoc, gazetteerDoc, typologyDoc, coords).places.Q220).not.toHaveProperty("sites");
  });

  it("resolves a phrase per eulogy when the gazetteer keys it so", () => {
    const docs = { places: {
      "mr:0406-galla": [{ role: "death", la: "ecclésiam Sancti Petri", source: "body" }],
      "mr:0710-petrus-vincioli": [{ role: "ministry", la: "ecclésiam Sancti Petri", source: "body" }],
      "mr:0101-almachius": [{ role: "death", la: "Romæ", source: "lead" }],
    } };
    const gaz = { places: {
      "ecclésiam Sancti Petri@mr:0406-galla": { wikidata: "Q12512", label: "St. Peter's Basilica", country: "VA", status: "reviewed" },
      "ecclésiam Sancti Petri@mr:0710-petrus-vincioli": { wikidata: "Q644850", label: "San Pietro", country: "IT", status: "reviewed" },
      "Romæ": { wikidata: "Q220", label: "Rome", country: "IT", status: "auto" },
    } };
    const { eulogies } = buildPlaces(docs, gaz, { typology: {} }, {});
    expect(eulogies["mr:0406-galla"].places[0].place).toBe("Q12512");
    expect(eulogies["mr:0710-petrus-vincioli"].places[0].place).toBe("Q644850");
    expect(eulogies["mr:0101-almachius"].places[0].place).toBe("Q220");
    expect(resolvedQids(docs, gaz)).toEqual(["Q220", "Q12512", "Q644850"]);
  });

  it("gives each eulogy its resolved places with their roles, typology, and the places' coordinates and labels", () => {
    const labels = { Q220: { en: "Rome", it: "Roma", fr: "Rome" }, Q490: { it: "Milano" } };
    expect(buildPlaces(placesDoc, gazetteerDoc, typologyDoc, coords, labels)).toEqual({
      places: {
        Q220: { label: "Rome", country: "IT", coords: [41.893, 12.483], labels: { en: "Rome", it: "Roma", fr: "Rome" } },
        Q490: { label: "Milan", country: "IT", coords: [45.464, 9.19], labels: { it: "Milano" } },
        Q999: { label: "Island", country: "GR", coords: null },
      },
      eulogies: {
        "mr:0101-almachius": { typology: "dies_natalis", places: [{ place: "Q220", la: "Romæ", it: "A Roma", roles: [{ role: "death" }] }] },
        "mr:0102-x": { typology: "depositio", places: [{ place: "Q490", la: "Mediolani", roles: [{ role: "burial" }] }] },
        "mr:0104-z": { typology: "dies_natalis", places: [{ place: "Q999", la: "Insula", roles: [{ role: "death" }] }] },
      },
    });
  });

  it("writes each place's labels in the interface languages' order, whatever order Wikidata gives them in", () => {
    const labels = { Q220: { pt: "Roma", en: "Rome", de: "Rom", it: "Roma" } };
    const snap = buildPlaces(placesDoc, gazetteerDoc, typologyDoc, coords, labels);
    expect(Object.keys(snap.places.Q220.labels ?? {})).toEqual(["en", "it", "de", "pt"]);
  });

  it("takes a language's label from the multilingual (mul) label when the item has none of its own", () => {
    const labels = { Q220: { mul: "Cúcuta" }, Q490: { it: "Milano", mul: "Milano (mul)" } };
    const { places } = buildPlaces(placesDoc, gazetteerDoc, typologyDoc, coords, labels);
    expect(places.Q220.labels).toEqual({ en: "Cúcuta", it: "Cúcuta", fr: "Cúcuta", de: "Cúcuta", es: "Cúcuta", pt: "Cúcuta" });
    expect(places.Q490.labels).toEqual({
      en: "Milano (mul)", it: "Milano", fr: "Milano (mul)", de: "Milano (mul)", es: "Milano (mul)", pt: "Milano (mul)",
    });
  });

  it("keeps a place without coordinates, for the index, with null coordinates", () => {
    const snap = buildPlaces(placesDoc, gazetteerDoc, typologyDoc, {});
    expect(snap.places.Q220.coords).toBeNull();
    expect(snap.eulogies["mr:0101-almachius"].places[0].place).toBe("Q220");
  });

  it("gives the QID as the label of a place the gazetteer has no label for", () => {
    const snap = buildPlaces(
      { places: { "mr:0101-a": [{ role: "death", la: "Nullibi", source: "lead" }] } },
      { places: { Nullibi: { wikidata: "Q5", status: "auto" } } },
      { typology: {} },
      {},
    );
    expect(snap.places.Q5.label).toBe("Q5");
  });

  it("lists the resolved QIDs once each, sorted", () => {
    expect(resolvedQids(placesDoc, gazetteerDoc)).toEqual(["Q220", "Q490", "Q999"]);
  });

  it("a eulogy without typology gets null", () => {
    const snap = buildPlaces(placesDoc, gazetteerDoc, { typology: {} }, coords);
    expect(snap.eulogies["mr:0101-almachius"].typology).toBeNull();
  });

  it("one entry per place, its roles merged", () => {
    const doc = { places: { "mr:0105-w": [
      { role: "death", la: "Romæ", source: "lead" },
      { role: "birth", la: "Mediolani", source: "curated" },
      { role: "burial", la: "in Urbe", source: "curated", person: "Felix", n: 2 },
      { role: "ministry", la: "Nusquam", source: "curated" },
    ] } };
    const gaz = { places: { ...gazetteerDoc.places, "in Urbe": { wikidata: "Q220", label: "Rome", country: "IT", status: "reviewed" } } };
    expect(buildPlaces(doc, gaz, { typology: {} }, coords).eulogies["mr:0105-w"]).toEqual({
      typology: null,
      places: [
        { place: "Q220", la: "Romæ", roles: [{ role: "death" }, { role: "burial", name: "Felix", n: 2 }] },
        { place: "Q490", la: "Mediolani", roles: [{ role: "birth" }] },
      ],
    });
    expect(resolvedQids(doc, gaz)).toEqual(["Q220", "Q490"]);
  });

  it("a role stated twice on one place is listed once", () => {
    const doc = { places: { "mr:0105-v": [
      { role: "death", la: "Romæ", source: "lead" },
      { role: "death", la: "in Urbe", source: "curated" },
      { role: "burial", la: "in Urbe", source: "curated", person: "Felix", n: 2 },
      { role: "burial", la: "Romæ", source: "curated", person: "Felix", n: 2 },
    ] } };
    const gaz = { places: { ...gazetteerDoc.places, "in Urbe": { wikidata: "Q220", label: "Rome", country: "IT", status: "reviewed" } } };
    expect(buildPlaces(doc, gaz, { typology: {} }, coords).eulogies["mr:0105-v"].places[0].roles).toEqual([
      { role: "death" }, { role: "burial", name: "Felix", n: 2 },
    ]);
  });

  it("copies a place's printed names, for the places the eulogies resolve to", () => {
    const variants = { $comment: "…", Q220: ["Roma", "Urbs"], Q404: ["Nusquam", "Nullibi"] };
    const snap = buildPlaces(placesDoc, gazetteerDoc, typologyDoc, coords, {}, variants);
    expect(snap.places.Q220.also).toEqual(["Roma", "Urbs"]);
    expect(snap.places.Q490.also).toBeUndefined();
    expect(snap.places).not.toHaveProperty("Q404");
  });
});

describe("parseWktPoint", () => {
  it("reads Wikidata's Point(lon lat) as [lat, lon]", () => {
    expect(parseWktPoint("Point(12.4825 41.8931)")).toEqual([41.8931, 12.4825]);
    expect(parseWktPoint("Point(-0.1275 51.507222222)")).toEqual([51.507222222, -0.1275]);
  });
  it("reads WDQS v2's (QLever's) POINT(lon lat) the same", () => {
    expect(parseWktPoint("POINT(5.793060 50.872500)")).toEqual([50.8725, 5.79306]);
    expect(parseWktPoint("POINT(-0.127500 51.507222)")).toEqual([51.507222, -0.1275]);
  });
  it("rejects anything else", () => {
    expect(parseWktPoint("<http://www.wikidata.org/entity/Q405> Point(1 2)")).toBeNull();
    expect(parseWktPoint("garbage")).toBeNull();
  });
});

describe("labelsQuery", () => {
  it("asks for the labels of the items in the six interface languages and the multilingual (mul) one", () => {
    const q = labelsQuery(["Q220", "Q490"]);
    expect(q).toContain("VALUES ?item { wd:Q220 wd:Q490 }");
    expect(q).toContain("rdfs:label ?label");
    expect(q).toContain('FILTER(LANG(?label) IN ("en", "it", "fr", "de", "es", "pt", "mul"))');
  });
});

describe("fetchPlaceData", () => {
  const previous = {
    places: {
      Q220: { coords: [41, 12] as [number, number], labels: { en: "Rome (old)" } },
      Q999: { coords: null, labels: { en: "Island (old)" } },
    },
  };
  const fresh = {
    coords: async () => ({ Q220: [41.9, 12.5] as [number, number], Q490: [45.5, 9.2] as [number, number] }),
    labels: async () => ({ Q220: { en: "Rome" }, Q490: { en: "Milan" } }),
  };
  const down = async () => { throw new Error("Wikidata SPARQL 429"); };

  it("keeps what Wikidata gives when both queries answer", async () => {
    const readPrevious = vi.fn(() => previous);
    expect(await fetchPlaceData(["Q220", "Q490"], readPrevious, fresh)).toEqual({
      coords: { Q220: [41.9, 12.5], Q490: [45.5, 9.2] },
      labels: { Q220: { en: "Rome" }, Q490: { en: "Milan" } },
    });
    expect(readPrevious).not.toHaveBeenCalled();
  });

  it("keeps the fresh coordinates when only the labels query fails", async () => {
    const data = await fetchPlaceData(["Q220", "Q490"], () => previous, { ...fresh, labels: down });
    expect(data.coords).toEqual({ Q220: [41.9, 12.5], Q490: [45.5, 9.2] });
    expect(data.labels).toEqual({ Q220: { en: "Rome (old)" }, Q999: { en: "Island (old)" } });
  });

  it("keeps the fresh labels when only the coordinates query fails", async () => {
    const data = await fetchPlaceData(["Q220", "Q490"], () => previous, { ...fresh, coords: down });
    expect(data.coords).toEqual({ Q220: [41, 12] });
    expect(data.labels).toEqual({ Q220: { en: "Rome" }, Q490: { en: "Milan" } });
  });
});

describe("buildPersons", () => {
  const personsDoc = { editions: { martyrologium_romanum_2004: {
    "mr:0206-paulus-miki-et-socii": [
      { name: "Paulus Miki", where: "text" },
      { name: "Ioannes de Goto Soan", where: { footnote: 1 } },
      { name: "Thomas Kozaki", where: { footnote: 1 } },
    ],
    "mr:0101-basilius": [{ name: "Basilius", where: "text" }],
  } } };
  const itemsDoc = { persons: {
    "mr:0206-paulus-miki-et-socii": {
      "Paulus Miki": { wikidata: "Q380649", status: "auto" },
      "Thomas Kozaki": { wikidata: null, status: "unresolved", note: "none" },
    },
    "mr:0101-basilius": { Basilius: { wikidata: "Q1", status: "reviewed" } },
  } };

  it("gives each person its QID when crmedr decided one, and labels in the interface languages' order", () => {
    const snap = buildPersons(personsDoc, itemsDoc, { Q380649: { pt: "Paulo Miki", en: "Paul Miki" }, Q9: { en: "unused" } });
    expect(snap.editions.martyrologium_romanum_2004["mr:0206-paulus-miki-et-socii"]).toEqual([
      { name: "Paulus Miki", where: "text", wikidata: "Q380649" },
      { name: "Ioannes de Goto Soan", where: { footnote: 1 } },
      { name: "Thomas Kozaki", where: { footnote: 1 } },
    ]);
    expect(snap.editions.martyrologium_romanum_2004["mr:0101-basilius"][0].wikidata).toBe("Q1");
    expect(Object.keys(snap.labels)).toEqual(["Q380649"]);
    expect(Object.keys(snap.labels.Q380649)).toEqual(["en", "pt"]);
  });

  it("takes a QID only from an auto or reviewed decision, whatever else crmedr may add", () => {
    const items = { persons: { "mr:0101-basilius": { Basilius: { wikidata: "Q1", status: "proposed" } } } };
    expect(buildPersons(personsDoc, items).editions.martyrologium_romanum_2004["mr:0101-basilius"][0].wikidata).toBeUndefined();
    expect(personQids(personsDoc, items)).toEqual([]);
  });

  it("lists the decided QIDs once each, sorted", () => {
    expect(personQids(personsDoc, itemsDoc)).toEqual(["Q1", "Q380649"]);
  });

  it("reads a second person of a name under name#n, and keeps n", () => {
    const doc = { editions: { martyrologium_romanum_2004: { "mr:0212-x": [
      { name: "Felix", where: { footnote: 1 } }, { name: "Felix", n: 2, where: { footnote: 1 } },
    ] } } };
    const items = { persons: { "mr:0212-x": { "Felix#2": { wikidata: "Q2", status: "reviewed" } } } };
    expect(buildPersons(doc, items).editions.martyrologium_romanum_2004["mr:0212-x"]).toEqual([
      { name: "Felix", where: { footnote: 1 } },
      { name: "Felix", n: 2, where: { footnote: 1 }, wikidata: "Q2" },
    ]);
  });

  it("lists an edition's persons from its marks when crmedr lists them only for the Latin (the Italian 2004)", () => {
    const IT = "martyrologium_romanum_2004_it_IT";
    const mentionsDoc = { editions: {
      martyrologium_romanum_2004: { "mr:0101-basilius": [{ kind: "person", where: "text", name: "Basilius" }] },
      [IT]: {
        "mr:0206-paulus-miki-et-socii": [
          { kind: "person", where: "text", name: "Paulus Miki" },
          { kind: "place", where: "text", name: null },
          { kind: "person", where: "text", name: "Paulus Miki" },
          { kind: "person", where: { footnote: 1 }, name: "Paulus Miki" },
          { kind: "person", where: { footnote: 1 }, name: "Thomas Kozaki", others: [{ name: "Felix", n: 2 }] },
          { kind: "event", where: "text", name: null },
        ],
      },
    } };
    const snap = buildPersons(personsDoc, itemsDoc, {}, mentionsDoc);
    expect(Object.keys(snap.editions)).toEqual(["martyrologium_romanum_2004", IT]);
    expect(snap.editions.martyrologium_romanum_2004["mr:0101-basilius"]).toEqual([{ name: "Basilius", where: "text", wikidata: "Q1" }]);
    expect(snap.editions[IT]["mr:0206-paulus-miki-et-socii"]).toEqual([
      { name: "Paulus Miki", where: "text", wikidata: "Q380649" },
      { name: "Thomas Kozaki", where: { footnote: 1 } },
      { name: "Felix", n: 2, where: { footnote: 1 } },
    ]);
  });

  it("keeps a person the eulogy only mentions as mentioned, from crmedr's persons and from the marks", () => {
    const doc = { editions: { martyrologium_romanum_2004: { "mr:0303-cunegundis-confugiae": [
      { name: "Cunegundis", where: "text" }, { name: "Henricus", where: "text", role: "mentioned" },
    ] } } };
    const items = { persons: { "mr:0303-cunegundis-confugiae": { Henricus: { wikidata: "Q103556", status: "auto" } } } };
    const IT = "martyrologium_romanum_2004_it_IT";
    const mentionsDoc = { editions: { [IT]: { "mr:0303-cunegundis-confugiae": [
      { kind: "person", where: "text", name: "Cunegundis" },
      { kind: "person", where: "text", name: "Henricus", role: "mentioned", commemorated_in: ["mr:0713-henricus-imperator"] },
    ] } } };
    const snap = buildPersons(doc, items, {}, mentionsDoc);
    expect(snap.editions.martyrologium_romanum_2004["mr:0303-cunegundis-confugiae"]).toEqual([
      { name: "Cunegundis", where: "text" },
      { name: "Henricus", where: "text", wikidata: "Q103556", role: "mentioned" },
    ]);
    expect(snap.editions[IT]["mr:0303-cunegundis-confugiae"]).toEqual([
      { name: "Cunegundis", where: "text" },
      { name: "Henricus", where: "text", wikidata: "Q103556", role: "mentioned" },
    ]);
  });

  it("copies a person's other names", () => {
    const doc = { editions: { martyrologium_romanum_2004: { "mr:0817-mamas": [
      { name: "Mamas", also: ["Mames"], where: "text" },
    ] } } };
    expect(buildPersons(doc, { persons: {} }).editions.martyrologium_romanum_2004["mr:0817-mamas"]).toEqual([
      { name: "Mamas", also: ["Mames"], where: "text" },
    ]);
  });
});

describe("fetchPersonLabels", () => {
  it("falls back to the previous snapshot's labels when Wikidata fails", async () => {
    const prev = { labels: { Q1: { en: "Basil (old)" } } };
    const down = async () => { throw new Error("Wikidata SPARQL 429"); };
    expect(await fetchPersonLabels(["Q1"], () => prev, down)).toEqual({ Q1: { en: "Basil (old)" } });
    expect(await fetchPersonLabels(["Q1"], () => prev, async () => ({ Q1: { en: "Basil" } }))).toEqual({ Q1: { en: "Basil" } });
  });
});

describe("buildPersonDetails", () => {
  const doc = {
    $comment: "crmedr's note",
    Q19546: {
      description: { en: "Greek bishop", la: "episcopus", it: "vescovo greco" },
      born: { year: 329, precision: "year", circa: true }, died: { year: 379, precision: "year", circa: false },
      image: { file: "Basil of Caesarea.jpg", author: "Anon.", license: "Public domain", license_url: null },
      wikipedia: { it: "Basilio di Cesarea", en: "Basil of Caesarea", ru: "Василий Великий" },
    },
    Q1: { description: {}, born: null, died: null, image: null, wikipedia: {} },
  } as const;

  it("keeps the QIDs the persons snapshot links to, each language-keyed field in the interface languages only", () => {
    expect(buildPersonDetails(doc, ["Q19546", "Q404"])).toEqual({
      Q19546: {
        description: { en: "Greek bishop", it: "vescovo greco" },
        born: { year: 329, precision: "year", circa: true }, died: { year: 379, precision: "year", circa: false },
        image: { file: "Basil of Caesarea.jpg", author: "Anon.", license: "Public domain", license_url: null },
        wikipedia: { en: "Basil of Caesarea", it: "Basilio di Cesarea" },
      },
    });
  });

  it("skips crmedr's \"$\" keys, even when asked for one", () => {
    expect(Object.keys(buildPersonDetails(doc, ["$comment", "Q19546"]))).toEqual(["Q19546"]);
  });

  it("passes the dates through as crmedr writes them", () => {
    const bce = { year: -150, precision: "century", circa: false } as const;
    expect(buildPersonDetails({ Q3: { born: bce, died: null } }, ["Q3"]).Q3.born).toEqual(bce);
  });

  it("fills what crmedr leaves out with nulls and empty maps", () => {
    expect(buildPersonDetails({ Q2: {} }, ["Q2"])).toEqual({
      Q2: { description: {}, born: null, died: null, image: null, wikipedia: {} },
    });
  });
});

describe("SPARQL prefixes", () => {
  it("every query declares the prefixes it uses (WDQS v2 / QLever predefines none)", () => {
    for (const q of [coordsQuery(["Q220"]), labelsQuery(["Q220"])]) {
      for (const p of new Set([...q.matchAll(/\b(wd|wdt|rdfs):[A-Za-z]/g)].map((m) => m[1]))) {
        expect(q).toContain(`PREFIX ${p}: <`);
      }
    }
    expect(coordsQuery(["Q220", "Q490"])).toContain("VALUES ?item { wd:Q220 wd:Q490 } ?item wdt:P625 ?c");
  });
});

describe("buildEventDetails", () => {
  const doc = {
    $comment: "crmedr's note",
    Q184332: {
      label: { la: "Concilium Ephesinum", en: "First Council of Ephesus", it: "Concilio di Efeso", ru: "Эфесский собор" },
      description: { en: "ecumenical council in 431", la: "concilium" },
      start: { year: 431, precision: "year", circa: false }, end: { year: 431, precision: "year", circa: false },
      place: "Q47611",
      wikipedia: { en: "Council of Ephesus", ru: "Третий Вселенский собор" },
    },
  } as const;

  it("keeps each event's Latin and interface-language labels, the others in the interface languages, its dates and place", () => {
    expect(buildEventDetails(doc)).toEqual({
      Q184332: {
        label: { la: "Concilium Ephesinum", en: "First Council of Ephesus", it: "Concilio di Efeso" },
        description: { en: "ecumenical council in 431" },
        start: { year: 431, precision: "year", circa: false }, end: { year: 431, precision: "year", circa: false },
        place: "Q47611",
        wikipedia: { en: "Council of Ephesus" },
      },
    });
  });

  it("fills what crmedr leaves out with nulls and empty maps", () => {
    expect(buildEventDetails({ Q1: {} })).toEqual({ Q1: { label: {}, description: {}, start: null, end: null, place: null, wikipedia: {} } });
  });
});

describe("buildPlaces: a place printed only in the Italian (crmedr #310)", () => {
  const placesDoc = { places: { "mr:1016-gerardus": [
    { role: "birth", la: "Muri in Lucánia", source: "curated" },
    { role: "death", it: "A Materdomini in Campania", source: "curated" },
  ] } };
  const gazetteerDoc = {
    places: { "Muri in Lucánia": { wikidata: "Q52613", label: "Muro Lucano", country: "IT", status: "reviewed" } },
    places_it: { "A Materdomini in Campania": { wikidata: "Q2387428", label: "Materdomini", country: "IT", status: "reviewed" } },
  };

  it("resolves it by its Italian in places_it, with no Latin form", () => {
    const { places, eulogies } = buildPlaces(placesDoc, gazetteerDoc, { typology: {} }, {});
    expect(eulogies["mr:1016-gerardus"].places).toEqual([
      { place: "Q52613", la: "Muri in Lucánia", roles: [{ role: "birth" }] },
      { place: "Q2387428", it: "A Materdomini in Campania", roles: [{ role: "death" }] },
    ]);
    expect(places.Q2387428).toMatchObject({ label: "Materdomini", country: "IT" });
    expect(resolvedQids(placesDoc, gazetteerDoc)).toEqual(["Q52613", "Q2387428"]);
  });

  it("keeps the Latin form and the Latin roles of an item stated both ways, in either order", () => {
    const g = {
      places: { Fictocastri: { wikidata: "Q7", label: "F", country: "IT", status: "reviewed" } },
      places_it: { "A Fittocastro": { wikidata: "Q7", label: "F", country: "IT", status: "reviewed" } },
    };
    const latin = { role: "birth", la: "Fictocastri", it: "A Fittocastro", source: "curated" };
    const italian = { role: "burial", it: "A Fittocastro", source: "curated" };
    const expected = [{ place: "Q7", la: "Fictocastri", it: "A Fittocastro", roles: [{ role: "birth" }], rolesIt: [{ role: "burial" }] }];
    for (const stated of [[latin, italian], [italian, latin]]) {
      const { eulogies } = buildPlaces({ places: { "mr:0101-x": stated } }, g, { typology: {} }, {});
      expect(eulogies["mr:0101-x"].places).toEqual(expected);
    }
    // A role both ways is the Latin's.
    const both = buildPlaces({ places: { "mr:0101-x": [{ ...italian, role: "birth" }, latin] } }, g, { typology: {} }, {});
    expect(both.eulogies["mr:0101-x"].places).toEqual([{ place: "Q7", la: "Fictocastri", it: "A Fittocastro", roles: [{ role: "birth" }] }]);
  });

  it("leaves it out when the gazetteer has no places_it", () => {
    const { eulogies } = buildPlaces(placesDoc, { places: gazetteerDoc.places }, { typology: {} }, {});
    expect(eulogies["mr:1016-gerardus"].places.map((p) => p.place)).toEqual(["Q52613"]);
  });
});
