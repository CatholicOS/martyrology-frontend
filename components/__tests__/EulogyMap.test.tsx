import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@/test/intl";
import EulogyMap from "@/components/EulogyMap";
import type { MapEntry } from "@/lib/map-data";

type Fn = (...a: unknown[]) => void;
interface FakeMarker { latlng: [number, number]; opts?: Record<string, unknown>; popup?: HTMLElement | (() => HTMLElement); handlers: Record<string, Fn>; opened: number; entryKey?: string }
const popupOf = (m: FakeMarker) => (typeof m.popup === "function" ? m.popup() : m.popup!);
const groups: { layers: FakeMarker[]; handlers: Record<string, Fn>; opts: Record<string, unknown> }[] = [];
const fitBounds = vi.fn();
const remove = vi.fn();
let zoom = 5;
const zoomToShowLayer = vi.fn((m: FakeMarker, cb: () => void) => cb());
const setView = vi.fn();
// What the cluster group shows for a marker: itself, or the cluster it is folded into.
let visibleParent: (m: FakeMarker) => unknown = (m) => m;
const popups: { latlng?: [number, number]; content?: HTMLElement }[] = [];

vi.mock("leaflet", () => {
  const map = () => ({ fitBounds, setView, remove, getZoom: () => zoom, getMaxZoom: () => 18 });
  const popup = () => {
    const p: { latlng?: [number, number]; content?: HTMLElement } & Record<string, unknown> = {
      setLatLng(l: [number, number]) { p.latlng = l; return p; },
      setContent(c: HTMLElement) { p.content = c; return p; },
      openOn() { popups.push(p); return p; },
    };
    return p;
  };
  const tileLayer = () => ({ addTo: () => undefined });
  const circleMarker = (latlng: [number, number], opts?: Record<string, unknown>) => {
    const m: FakeMarker & Record<string, unknown> = {
      latlng, opts, handlers: {}, opened: 0,
      bindPopup(el: HTMLElement | (() => HTMLElement)) { m.popup = el; return m; },
      on(ev: string, fn: Fn) { m.handlers[ev] = fn; return m; },
      openPopup() { m.opened++; return m; },
      getLatLng() {
        return { lat: latlng[0], lng: latlng[1], equals: (o: { lat: number; lng: number }) => o.lat === latlng[0] && o.lng === latlng[1] };
      },
      setStyle() { return m; },
    };
    return m;
  };
  const markerClusterGroup = (opts: Record<string, unknown>) => {
    const g = {
      layers: [] as FakeMarker[], handlers: {} as Record<string, Fn>, opts,
      addTo() { groups.push(g); return g; },
      addLayers(ls: FakeMarker[]) { g.layers.push(...ls); return g; },
      clearLayers() { g.layers.length = 0; return g; },
      on(ev: string, fn: Fn) { g.handlers[ev] = fn; return g; },
      zoomToShowLayer,
      getVisibleParent: (m: FakeMarker) => visibleParent(m),
    };
    return g;
  };
  const L = { map, tileLayer, circleMarker, markerClusterGroup, popup };
  return { default: L, ...L };
});
vi.mock("leaflet.markercluster", async () => {
  const { markerClusterGroup } = (await import("leaflet")) as unknown as { markerClusterGroup: (o: Record<string, unknown>) => unknown };
  return { MarkerClusterGroup: function MarkerClusterGroup(opts: Record<string, unknown>) { return markerClusterGroup(opts); } };
});

const e = (id: string, qid: string, coords: [number, number]): MapEntry => ({
  id, key: `${id}@${qid}`, roles: [{ role: "death" }], subject: `Subject ${id}`, editionSubject: `Subject ${id}`, day: { mm: 1, dd: 2 }, entry: 1, qid, la: "Romæ", label: "Rome", labelLang: "en", labelEn: "Rome", country: "IT", coords, typology: "dies_natalis",
});
const entries = [e("mr:0102-a", "Q220", [41.9, 12.5]), e("mr:0102-b", "Q220", [41.9, 12.5]), e("mr:0102-c", "Q84", [51.5, -0.1])];

describe("EulogyMap", () => {
  beforeEach(() => {
    groups.length = 0;
    fitBounds.mockClear();
    remove.mockClear();
    zoomToShowLayer.mockClear();
    setView.mockClear();
    visibleParent = (m) => m;
    popups.length = 0;
    zoom = 5;
  });

  it("puts one marker per eulogy in a cluster group and fits them", async () => {
    const { unmount } = render(<EulogyMap entries={entries} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(3));
    expect(groups[0].opts).toMatchObject({ zoomToBoundsOnClick: false, spiderfyOnMaxZoom: false });
    // Chunked loading keeps adding a superseded set after clearLayers (markercluster 1.5.3; not retried on 2.0).
    expect(groups[0].opts.chunkedLoading).toBeFalsy();
    expect(fitBounds).toHaveBeenCalled();
    unmount();
    expect(remove).toHaveBeenCalled();
  });

  it("a marker's popup links to the eulogy in the reader", async () => {
    render(<EulogyMap entries={entries} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(3));
    expect(typeof groups[0].layers[0].popup).toBe("function"); // built when opened, not per marker per keystroke
    const popup = popupOf(groups[0].layers[0]);
    expect(popup.textContent).toContain("Subject mr:0102-a");
    expect(popup.querySelector("a[data-read]")!.getAttribute("href")).toBe("/en/read/mr_2004/01/02#mr:0102-a");
  });

  it("the popup's link keeps the interface language", async () => {
    render(<EulogyMap entries={entries} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={vi.fn()} />, { locale: "it" });
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(3));
    expect(popupOf(groups[0].layers[0]).querySelector("a[data-read]")!.getAttribute("href")).toBe("/it/read/mr_2004/01/02#mr:0102-a");
  });

  it("the popup marks the printed place as Latin, and a place name that fell back to English as English", async () => {
    render(<EulogyMap entries={entries} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={vi.fn()} />, { locale: "it" });
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(3));
    const popup = popupOf(groups[0].layers[0]);
    expect(popup.querySelector('[lang="la"]')!.textContent).toBe("Romæ");
    expect(popup.querySelector('a[href^="https://www.wikidata.org/"]')!.getAttribute("lang")).toBe("en");
  });

  it("the popup marks a place printed only in the Italian as Italian (crmedr #310)", async () => {
    const materdomini: MapEntry = { ...e("mr:1016-gerardus", "Q2387428", [40.8, 15.2]), la: undefined, it: "A Materdomini in Campania" };
    render(<EulogyMap entries={[materdomini]} edition="mr_2004_it" selected={null} onSelect={vi.fn()} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(1));
    const popup = popupOf(groups[0].layers[0]);
    expect(popup.querySelector('[lang="it"]')!.textContent).toBe("A Materdomini in Campania");
    expect(popup.querySelector('[lang="la"]')).toBeNull();
  });

  it("a place whose site is disputed gets a hollow marker at each possible site, named in its popup", async () => {
    const onSelect = vi.fn();
    const onPlace = vi.fn();
    const emmaus: MapEntry = {
      ...e("mr:0925-cleopha", "Q165887", [31.84, 34.99]), la: "castéllo Emmaus", label: "Emmaus", labelEn: "Emmaus",
      sites: [
        { qid: "Q847246", label: "Emmaus Nicopolis", labelLang: "en", coords: [31.84, 34.99] },
        { qid: "Q335023", label: "Abu Ghosh", labelLang: "en", coords: [31.8, 35.11] },
      ],
    };
    render(<EulogyMap entries={[emmaus, entries[2]]} edition="mr_2004" selected={null} onSelect={onSelect} onPlace={onPlace} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(3));
    const [nicopolis, abuGhosh, london] = groups[0].layers;
    expect([nicopolis.latlng, abuGhosh.latlng]).toEqual([[31.84, 34.99], [31.8, 35.11]]);
    expect(nicopolis.opts?.fillOpacity).toBeLessThan(london.opts!.fillOpacity as number);
    expect(nicopolis.opts?.dashArray).toBeTruthy();
    const popup = popupOf(abuGhosh);
    expect(popup.textContent).toContain("Possible site: Abu Ghosh");
    expect(popup.querySelector('a[href="https://www.wikidata.org/wiki/Q335023"]')!.textContent).toBe("Abu Ghosh");
    abuGhosh.handlers.click();
    expect(onSelect).toHaveBeenCalledWith("mr:0925-cleopha@Q165887");
    // Two of its sites in one cluster list the eulogy once.
    groups[0].handlers.clusterclick({ layer: { getAllChildMarkers: () => [nicopolis, abuGhosh], zoomToBounds: vi.fn(), spiderfy: vi.fn() } });
    expect(onPlace).not.toHaveBeenCalled(); // two points: the cluster zooms
    zoom = 18;
    groups[0].handlers.clusterclick({ layer: { getAllChildMarkers: () => [nicopolis, abuGhosh], zoomToBounds: vi.fn(), spiderfy: vi.fn() } });
    expect(onPlace).toHaveBeenCalledWith(["mr:0925-cleopha@Q165887"]);
  });

  it("selecting a disputed place from one of its sites reveals that site, not the first", async () => {
    const emmaus: MapEntry = {
      ...e("mr:0925-cleopha", "Q165887", [31.84, 34.99]),
      sites: [
        { qid: "Q847246", label: "Emmaus Nicopolis", labelLang: "en", coords: [31.84, 34.99] },
        { qid: "Q335023", label: "Abu Ghosh", labelLang: "en", coords: [31.8, 35.11] },
      ],
    };
    const onSelect = vi.fn();
    const onPlace = vi.fn();
    // One array, as MapPage's memo hands it: new entries would rebuild the markers.
    const shown = [emmaus];
    const { rerender } = render(<EulogyMap entries={shown} edition="mr_2004" selected={null} onSelect={onSelect} onPlace={onPlace} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(2));
    const [nicopolis, abuGhosh] = groups[0].layers;
    abuGhosh.handlers.click();
    rerender(<EulogyMap entries={shown} edition="mr_2004" selected={{ key: "mr:0925-cleopha@Q165887", n: 1 }} onSelect={onSelect} onPlace={onPlace} />);
    await waitFor(() => expect(abuGhosh.opened).toBe(1));
    expect(nicopolis.opened).toBe(0);
  });

  it("clicking a marker selects its eulogy", async () => {
    const onSelect = vi.fn();
    render(<EulogyMap entries={entries} edition="mr_2004" selected={null} onSelect={onSelect} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(3));
    groups[0].layers[2].handlers.click();
    expect(onSelect).toHaveBeenCalledWith("mr:0102-c@Q84");
  });

  it("a cluster at one place lists that place; a mixed cluster zooms in", async () => {
    const onPlace = vi.fn();
    render(<EulogyMap entries={entries} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={onPlace} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(3));
    const [a, b, c] = groups[0].layers;
    const zoomToBounds = vi.fn();
    groups[0].handlers.clusterclick({ layer: { getAllChildMarkers: () => [a, b], zoomToBounds, spiderfy: vi.fn() } });
    expect(onPlace).toHaveBeenCalledWith(["mr:0102-a@Q220", "mr:0102-b@Q220"]);
    expect(zoomToBounds).not.toHaveBeenCalled();
    groups[0].handlers.clusterclick({ layer: { getAllChildMarkers: () => [a, c], zoomToBounds, spiderfy: vi.fn() } });
    expect(zoomToBounds).toHaveBeenCalled();
  });

  it("a small cluster at one place fans out its markers, and still lists them", async () => {
    const onPlace = vi.fn();
    render(<EulogyMap entries={entries} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={onPlace} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(3));
    const [a, b] = groups[0].layers;
    const spiderfy = vi.fn();
    groups[0].handlers.clusterclick({ layer: { getAllChildMarkers: () => [a, b], zoomToBounds: vi.fn(), spiderfy } });
    expect(spiderfy).toHaveBeenCalled();
    expect(popups).toHaveLength(0);
    expect(onPlace).toHaveBeenCalledWith(["mr:0102-a@Q220", "mr:0102-b@Q220"]);
  });

  it("a large cluster at one place opens a popup listing its eulogies; picking one selects it", async () => {
    const onSelect = vi.fn();
    const many = Array.from({ length: 16 }, (_, i) => e(`mr:0102-s${i}`, "Q220", [41.9, 12.5]));
    render(<EulogyMap entries={many} edition="mr_2004" selected={null} onSelect={onSelect} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(16));
    const spiderfy = vi.fn();
    groups[0].handlers.clusterclick({ layer: { getAllChildMarkers: () => groups[0].layers, zoomToBounds: vi.fn(), spiderfy } });
    expect(spiderfy).not.toHaveBeenCalled();
    expect(popups).toHaveLength(1);
    const content = popups[0].content!;
    expect(content.textContent).toContain("16 eulogies here");
    const buttons = content.querySelectorAll("button");
    expect(buttons).toHaveLength(16);
    // The ID too: two eulogies at one place can share a subject.
    expect(buttons[3].textContent).toBe("Subject mr:0102-s3 · mr:0102-s3");
    expect(buttons[3].querySelector(".font-mono")?.textContent).toBe("mr:0102-s3");
    buttons[3].click();
    expect(onSelect).toHaveBeenCalledWith("mr:0102-s3@Q220");
  });

  it("a cluster of different places at one point lists them all", async () => {
    const onPlace = vi.fn();
    const twin = [e("mr:0521-a", "Q48338", [38.7, 35.5]), e("mr:0521-b", "Q10439273", [38.7, 35.5])];
    render(<EulogyMap entries={twin} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={onPlace} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(2));
    const [a, b] = groups[0].layers;
    groups[0].handlers.clusterclick({ layer: { getAllChildMarkers: () => [a, b], zoomToBounds: vi.fn(), spiderfy: vi.fn() } });
    expect(onPlace).toHaveBeenCalledWith(["mr:0521-a@Q48338", "mr:0521-b@Q10439273"]);
  });

  it("a cluster that still holds several places at the deepest zoom lists them instead of zooming", async () => {
    const onPlace = vi.fn();
    const near = [e("mr:0101-rieti", "Q1", [42.4, 12.86]), e("mr:0101-sabina", "Q2", [42.4002, 12.8601])];
    render(<EulogyMap entries={near} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={onPlace} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(2));
    zoom = 18;
    const zoomToBounds = vi.fn();
    const [a, b] = groups[0].layers;
    groups[0].handlers.clusterclick({ layer: { getAllChildMarkers: () => [a, b], zoomToBounds, spiderfy: vi.fn() } });
    expect(zoomToBounds).not.toHaveBeenCalled();
    expect(onPlace).toHaveBeenCalledWith(["mr:0101-rieti@Q1", "mr:0101-sabina@Q2"]);
  });

  it("selecting a eulogy whose marker is shown opens its popup", async () => {
    const { rerender } = render(<EulogyMap entries={entries} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(3));
    rerender(<EulogyMap entries={entries} edition="mr_2004" selected={{ key: "mr:0102-c@Q84", n: 1 }} onSelect={vi.fn()} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0].layers[2].opened).toBe(1));
    expect(zoomToShowLayer).not.toHaveBeenCalled();
  });

  it("selecting a eulogy folded into a cluster opens its popup at its place, without spiderfying the cluster", async () => {
    const { rerender } = render(<EulogyMap entries={entries} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(3));
    visibleParent = () => ({ cluster: true });
    rerender(<EulogyMap entries={entries} edition="mr_2004" selected={{ key: "mr:0102-a@Q220", n: 1 }} onSelect={vi.fn()} onPlace={vi.fn()} />);
    await waitFor(() => expect(popups).toHaveLength(1));
    expect(popups[0].latlng).toEqual([41.9, 12.5]);
    expect(popups[0].content!.textContent).toContain("Subject mr:0102-a");
    expect(setView).toHaveBeenCalledWith([41.9, 12.5], expect.any(Number));
    expect(zoomToShowLayer).not.toHaveBeenCalled();
  });

  it("selecting the same eulogy again reopens its popup", async () => {
    const { rerender } = render(<EulogyMap entries={entries} edition="mr_2004" selected={{ key: "mr:0102-c@Q84", n: 1 }} onSelect={vi.fn()} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0]?.layers[2]?.opened).toBe(1));
    rerender(<EulogyMap entries={entries} edition="mr_2004" selected={{ key: "mr:0102-c@Q84", n: 2 }} onSelect={vi.fn()} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0].layers[2].opened).toBe(2));
  });

  it("new entries replace the markers in the same group", async () => {
    const { rerender } = render(<EulogyMap entries={entries} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(3));
    rerender(<EulogyMap entries={entries.slice(2)} edition="mr_2004" selected={null} onSelect={vi.fn()} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0].layers).toHaveLength(1));
    expect(groups).toHaveLength(1);
  });

  it("one eulogy at two places is two markers, each picked by its own key", async () => {
    const onSelect = vi.fn();
    const two = [e("mr:0103-x", "Q220", [41.9, 12.5]), { ...e("mr:0103-x", "Q490", [45.5, 9.2]), roles: [{ role: "birth" }] }];
    render(<EulogyMap entries={two} edition="mr_2004" selected={null} onSelect={onSelect} onPlace={vi.fn()} />);
    await waitFor(() => expect(groups[0]?.layers).toHaveLength(2));
    groups[0].layers[1].handlers.click();
    expect(onSelect).toHaveBeenCalledWith("mr:0103-x@Q490");
    expect(popupOf(groups[0].layers[1]).textContent).toContain("Place of birth");
    expect(popupOf(groups[0].layers[0]).textContent).not.toContain("Place of death");
  });
});
