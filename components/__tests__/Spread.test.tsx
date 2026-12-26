import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor, act } from "@/test/intl";

const { signInMock } = vi.hoisted(() => ({ signInMock: vi.fn() }));
vi.mock("next-auth/react", () => ({ signIn: signInMock }));
vi.mock("@/lib/api", () => {
  class ApiError extends Error {
    constructor(public status: number, public title: string) { super(title); }
  }
  return { getDay: vi.fn(), getElogium: vi.fn(), ApiError };
});

// The real Link, with its prefetch setting shown as data-prefetch, so tests can see it.
vi.mock("@/i18n/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/i18n/navigation")>();
  const Link = (p: React.ComponentProps<typeof actual.Link>) => <actual.Link {...p} data-prefetch={p.prefetch === undefined ? undefined : String(p.prefetch)} />;
  return { ...actual, Link };
});

import styles from "@/components/page.module.css";
import Spread from "@/components/Spread";
import { ApiError, getDay, getElogium } from "@/lib/api";
import { __resetPlacements } from "@/lib/use-placements";
import type { DayOut, EditionOut, ElogiumOut } from "@/lib/types";

const A = "martyrologium_romanum_2004";
const B = "martyrologium_romanum_1749";
const ed = (edition_id: string, year: number, locale: string, aligned: boolean | null = true): EditionOut => ({
  edition_id, year, locale, nature: "editio_typica", book: "martyrologium", scope: {}, promulgation: {},
  governance: { governing_body: "", type: "" }, availability: { status: "public" }, aligned,
});
const EDITIONS = [ed(A, 2004, "la"), ed(B, 1749, "la")];
const el = (id: string, entry: number, text: string): ElogiumOut => ({ id, entry, asterisk: false, unnumbered: false, anchor_day: "10-04", text });
const day = (edition: string, elogia: ElogiumOut[], access = "public"): DayOut => ({
  titulus: null, elogia, conclusio: "Et alibi. R. Deo gratias.",
  metadata: { edition, month: 10, day: 4, access },
});

function serve(days: Record<string, DayOut>) {
  vi.mocked(getDay).mockImplementation(async (edition: string) => days[edition]);
}
const cellOf = (text: string) => screen.getByText(text).closest("[data-row]")!;

beforeEach(() => {
  __resetPlacements();
  vi.mocked(getDay).mockReset();
  vi.mocked(getElogium).mockReset();
});

describe("Spread", () => {
  it("sets each side's rubrics in that side's cell after the eulogy they follow", async () => {
    const b = { ...day(B, [el("mr:x", 4, "Romae passio sancti X.")]), rubricae: [{ after: "mr:x", text: "Quod sequitur legitur." }] };
    serve({ [A]: day(A, [el("mr:x", 1, "Romae sancti X.")]), [B]: b });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} />);
    const rubric = await screen.findByText("Quod sequitur legitur.");
    expect(rubric).toHaveClass(styles.rubrica);
    expect(cellOf("Quod sequitur legitur.")).toBe(cellOf("Romae passio sancti X."));
  });

  it("with the IDs, sets each sheet's subject in its own edition's language", async () => {
    const EN = "martyrologium_romanum_1914_en_unofficial";
    serve({
      [A]: day(A, [el("mr:1002-leodegarius-augustodunensis", 1, "Augustoduni sancti Leodegarii.")]),
      [EN]: day(EN, [el("mr:1002-leodegarius-augustodunensis", 3, "At Autun, St. Leodegarius.")]),
    });
    render(<Spread a={A} b={EN} editions={[...EDITIONS, ed(EN, 1914, "en")]} mm={10} dd={4} signedIn={false} turn={null} showIds />);
    await screen.findByText("Augustoduni sancti Leodegarii.");
    expect(screen.getByText("Sanctus Leodegarius Augustodunensis")).toHaveAttribute("lang", "la");
    expect(cellOf("Sanctus Leodegarius Augustodunensis")).toHaveAttribute("data-side", "a");
    expect(cellOf("Saint Leodegar of Autun")).toHaveAttribute("data-side", "b");
    expect(cellOf("Sanctus Leodegarius Augustodunensis")).toBe(cellOf("Augustoduni sancti Leodegarii."));
    expect(screen.getByText("Saint Leodegar of Autun")).toHaveAttribute("lang", "en");
    expect(cellOf("Saint Leodegar of Autun")).toBe(cellOf("At Autun, St. Leodegarius."));
  });

  it("sets a eulogy level with its counterpart, on its own sheet", async () => {
    serve({ [A]: day(A, [el("mr:x", 1, "Romae sancti X.")]), [B]: day(B, [el("mr:x", 4, "Romae passio sancti X.")]) });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} />);
    await screen.findByText("Romae sancti X.");
    const left = cellOf("Romae sancti X.");
    const right = cellOf("Romae passio sancti X.");
    expect(left.getAttribute("data-row")).toBe(right.getAttribute("data-row"));
    expect(left.getAttribute("data-side")).toBe("a");
    expect(right.getAttribute("data-side")).toBe("b");
    expect(screen.getByText("Martyrologium Romanum 2004 · Latin")).toBeInTheDocument();
    expect(screen.getByText("Martyrologium Romanum 1749 · Latin")).toBeInTheDocument();
  });

  it("notes a eulogy the other edition prints on another day, linking there in the same pairing", async () => {
    serve({ [A]: day(A, [el("mr:x", 1, "Sancti X."), el("mr:w", 2, "Sancti W.")]), [B]: day(B, [el("mr:x", 4, "Sancti X antiqui.")]) });
    let resolve!: (v: unknown) => void;
    vi.mocked(getElogium).mockReturnValue(new Promise((r) => { resolve = r; }) as never);
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} />);
    expect((await screen.findByText(/not on this day in/)).closest("p")).toHaveTextContent("[not on this day in 1749]");
    resolve({ id: "mr:w", subject: {}, anchor_day: "10-05", deprecated: false,
      editions: { [B]: { day_printed: "10-05", entry: 3, asterisk: false, unnumbered: false, text: null } } });
    const link = await screen.findByRole("link", { name: /5 October, n\. 3/ });
    expect(link).toHaveAttribute("href", `/en/read/${A}/10/05?with=${B}`);
    expect(link.closest("[data-row]")!.getAttribute("data-row")).toBe(cellOf("Sancti W.").getAttribute("data-row"));
  });

  it("keeps the asterisk in the note of a eulogy printed elsewhere", async () => {
    serve({ [A]: day(A, [el("mr:w", 2, "Sancti W.")]), [B]: day(B, []) });
    vi.mocked(getElogium).mockResolvedValue({ id: "mr:w", subject: {}, anchor_day: "10-05", deprecated: false,
      editions: { [B]: { day_printed: "10-05", entry: 9, asterisk: true, unnumbered: false, text: null } } });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} />);
    expect(await screen.findByRole("link", { name: /5 October, n\. 9\*/ })).toBeInTheDocument();
  });

  it("notes a eulogy the other edition does not print", async () => {
    serve({ [A]: day(A, [el("mr:w", 2, "Sancti W.")]), [B]: day(B, []) });
    vi.mocked(getElogium).mockResolvedValue({ id: "mr:w", subject: {}, anchor_day: "10-04", deprecated: false, editions: {} });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} />);
    expect((await screen.findByText(/not in/)).closest("p")).toHaveTextContent("[not in 1749]");
  });

  it("names editions of the same year by year and language", async () => {
    const IT = "martyrologium_romanum_2004_it_IT";
    serve({ [A]: day(A, [el("mr:w", 2, "Sancti W.")]), [IT]: day(IT, []) });
    vi.mocked(getElogium).mockResolvedValue({ id: "mr:w", subject: {}, anchor_day: "10-04", deprecated: false, editions: {} });
    render(<Spread a={A} b={IT} editions={[...EDITIONS, ed(IT, 2004, "it-IT")]} mm={10} dd={4} signedIn={false} turn={null} />);
    expect((await screen.findByText(/not in/)).closest("p")).toHaveTextContent("[not in 2004 Italian]");
  });

  it("falls back to two independent pages for an unaligned edition, saying why", async () => {
    const EN = "martyrologium_romanum_1914_en_unofficial";
    serve({ [A]: day(A, [el("mr:x", 1, "Sancti X.")]), [EN]: day(EN, [{ ...el("mr:x", 1, "Of Saint X."), id: null }]) });
    render(<Spread a={A} b={EN} editions={[...EDITIONS, ed(EN, 1914, "en", false)]} mm={10} dd={4} signedIn={false} turn={null} />);
    expect(await screen.findByText("Of Saint X.")).toBeInTheDocument();
    expect(screen.getByText("The 1914 English edition is not yet aligned, so its eulogies are not matched.")).toBeInTheDocument();
    expect(screen.getByText("Sancti X.").closest("[data-row]")).toBeNull();
  });

  it("shows the locked notice on a locked side, and the other side reads", async () => {
    serve({ [A]: day(A, [el("mr:x", 1, "Sancti X.")]), [B]: day(B, [{ ...el("mr:x", 4, ""), text: null }], "restricted-texts") });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} />);
    expect(await screen.findByText("Sancti X.")).toBeInTheDocument();
    expect(screen.getByText(/is a copyrighted edition/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(signInMock).toHaveBeenCalledWith("zitadel");
  });

  it("shows one loading state until both sides settle, and turns only the settled content", async () => {
    let resolveB!: (d: DayOut) => void;
    vi.mocked(getDay).mockImplementation((edition: string) =>
      edition === A ? Promise.resolve(day(A, [el("mr:x", 1, "Romae sancti X.")])) : new Promise((r) => { resolveB = r; }),
    );
    const { container } = render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn="next" />);
    await waitFor(() => expect(resolveB).toBeDefined());
    await act(async () => { await Promise.resolve(); });
    expect(screen.getAllByRole("status")).toHaveLength(2);
    expect(screen.queryByText("Romae sancti X.")).toBeNull();
    expect(container.querySelector("[data-row]")).toBeNull();
    expect(container.querySelectorAll(`.${styles.turnNext}`)).toHaveLength(0);
    await act(async () => { resolveB(day(B, [el("mr:x", 4, "Romae passio sancti X.")])); });
    await screen.findByText("Romae passio sancti X.");
    expect(container.querySelectorAll(`.${styles.turnNext}`)).toHaveLength(1);
    expect(container.querySelectorAll(`.${styles.turnPrev}`)).toHaveLength(0);
  });

  it("shows a side that settled locked while the other is still loading", async () => {
    vi.mocked(getDay).mockImplementation((edition: string) =>
      edition === B
        ? Promise.resolve(day(B, [{ ...el("mr:x", 4, ""), text: null }], "restricted-texts"))
        : new Promise<DayOut>(() => {}), // A never settles in this test
    );
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} />);
    // B's locked notice (with its Sign in button) does not wait for A.
    expect(await screen.findByText(/is a copyrighted edition/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText("Loading…")).toBeInTheDocument(); // A's placeholder
  });

  it("labels every eulogy cell with its edition, for screen readers", async () => {
    serve({ [A]: day(A, [el("mr:x", 1, "Romae sancti X.")]), [B]: day(B, [el("mr:x", 4, "Romae passio sancti X.")]) });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} />);
    await screen.findByText("Romae sancti X.");
    expect(within(cellOf("Romae sancti X.") as HTMLElement).getByText("2004")).toBeInTheDocument();
    expect(within(cellOf("Romae passio sancti X.") as HTMLElement).getByText("1749")).toBeInTheDocument();
  });

  it("tags the B cell only when it has a eulogy or a note", async () => {
    serve({ [A]: day(A, [{ ...el("mr:x", 1, "Sancti X."), id: null }]), [B]: day(B, []) });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} />);
    await screen.findByText("Sancti X.");
    const b = document.querySelector(`[data-row="2"][data-side="b"]`) as HTMLElement;
    expect(b).not.toBeNull();
    expect(within(b).queryByText("1749")).toBeNull();
    expect(b.className).not.toMatch(/ruled/);
  });

  it("shows independent pages until the editions' alignment is known", async () => {
    serve({ [A]: day(A, [el("mr:x", 1, "Sancti X.")]), [B]: day(B, [el("mr:x", 4, "Sancti X antiqui.")]) });
    render(<Spread a={A} b={B} editions={[]} mm={10} dd={4} signedIn={false} turn={null} />);
    await screen.findByText("Sancti X antiqui.");
    expect(document.querySelector("[data-row]")).toBeNull();
  });

  it("marks each sheet's curators' notes from † down that sheet, with the ids shown", async () => {
    serve({
      [A]: day(A, [el("mr:0104-ferreolus-ucetiae", 4, "Sancti Ferreoli."), el("mr:x", 5, "Sancti X.")]),
      [B]: day(B, [el("mr:x", 1, "Sancti X, 1749."), el("mr:0220-eleutherius-et-socii", 3, "In Perside sancti Eleutherii.")]),
    });
    vi.mocked(getElogium).mockReturnValue(new Promise(() => {})); // the one-sided rows' placements
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} showIds />);
    await screen.findByText("Sancti Ferreoli.");
    const notes = screen.getAllByRole("complementary", { name: "Editorial notes" });
    expect(notes.map((n) => n.closest("[data-side]")!.getAttribute("data-side"))).toEqual(["a", "b"]);
    expect(notes[1]).toHaveTextContent(/^†The 1749 edition names Eleutherius/);
    const marks = screen.getAllByRole("link", { name: "Editorial note 1" });
    expect(marks.map((m) => m.getAttribute("href"))).toEqual([
      `#note-${A}-mr:0104-ferreolus-ucetiae`, `#note-${B}-mr:0220-eleutherius-et-socii`,
    ]);
  });

  it("sets each sheet's printed footnotes on that sheet only", async () => {
    const withFn = (e: ElogiumOut, mark: string) => ({ ...e, footnotes: [{ mark, after: null, text: `Nota ${mark}.` }] });
    serve({
      [A]: day(A, [withFn(el("mr:x", 1, "Romae sancti X."), "1")]),
      [B]: day(B, [el("mr:x", 4, "Romae passio sancti X.")]),
    });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} />);
    await screen.findByText(/Romae sancti X\./);
    const lists = screen.getAllByRole("complementary", { name: "Footnotes" });
    expect(lists.map((l) => l.closest("[data-side]")!.getAttribute("data-side"))).toEqual(["a"]);
    expect(screen.getByRole("link", { name: "Footnote 1" })).toHaveAttribute("href", `#fn-${A}-mr:x-1`);
  });
});

describe("Spread diff view", () => {
  const absent = (id: string) => ({ id, subject: {}, anchor_day: "10-04", deprecated: false, editions: {} });

  it("shows only the eulogy the other edition does not print, with its ID", async () => {
    serve({ [A]: day(A, [el("mr:x", 1, "Sancti X."), el("mr:w", 2, "Sancti W.")]), [B]: day(B, [el("mr:x", 4, "Sancti X antiqui.")]) });
    vi.mocked(getElogium).mockResolvedValue(absent("mr:w"));
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} diff />);
    expect(await screen.findByText("Sancti W.")).toBeInTheDocument();
    expect((await screen.findByText(/not in/)).closest("p")).toHaveTextContent("[not in 1749]");
    expect(screen.queryByText("Sancti X.")).not.toBeInTheDocument();
    expect(screen.queryByText("Sancti X antiqui.")).not.toBeInTheDocument();
    expect(screen.getByText("mr:w")).toBeInTheDocument();
  });

  it("links an elsewhere note to the other day, keeping the diff view", async () => {
    serve({ [A]: day(A, [el("mr:w", 2, "Sancti W.")]), [B]: day(B, []) });
    vi.mocked(getElogium).mockResolvedValue({ id: "mr:w", subject: {}, anchor_day: "10-05", deprecated: false,
      editions: { [B]: { day_printed: "10-05", entry: 3, asterisk: false, unnumbered: false, text: null } } });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} diff />);
    expect(await screen.findByRole("link", { name: /5 October, n\. 3/ })).toHaveAttribute("href", `/en/read/${A}/10/05?with=${B}&diff=1`);
  });

  it("does not prefetch the other day an elsewhere note links to", async () => {
    // One link per note: prefetching them all, with the day's own requests, tripped the site's rate limit.
    serve({ [A]: day(A, [el("mr:w", 2, "Sancti W.")]), [B]: day(B, []) });
    vi.mocked(getElogium).mockResolvedValue({ id: "mr:w", subject: {}, anchor_day: "10-05", deprecated: false,
      editions: { [B]: { day_printed: "10-05", entry: 3, asterisk: false, unnumbered: false, text: null } } });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} />);
    expect(await screen.findByRole("link", { name: /5 October, n\. 3/ })).toHaveAttribute("data-prefetch", "false");
  });

  it("says when both editions print the same eulogies", async () => {
    serve({ [A]: day(A, [el("mr:x", 1, "Sancti X."), el("mr:y", 2, "Sancti Y.")]), [B]: day(B, [el("mr:y", 1, "Sancti Y antiqui."), el("mr:x", 2, "Sancti X antiqui.")]) });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} diff />);
    expect(await screen.findByText("Both editions print the same eulogies on this day.")).toBeInTheDocument();
    expect(screen.queryByText("Sancti X.")).not.toBeInTheDocument();
    expect(screen.queryByText("Sancti Y antiqui.")).not.toBeInTheDocument();
  });

  it("says it is checking while placements load", async () => {
    serve({ [A]: day(A, [el("mr:w", 2, "Sancti W.")]), [B]: day(B, []) });
    vi.mocked(getElogium).mockReturnValue(new Promise(() => {}));
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} diff />);
    expect(await screen.findByRole("status")).toHaveTextContent("Checking the other edition…");
    expect(screen.queryByText("Sancti W.")).not.toBeInTheDocument();
  });

  it("keeps the day heading but not the rubrics or the conclusio", async () => {
    const b = { ...day(B, [el("mr:x", 4, "Romae passio sancti X.")]), rubricae: [{ after: "mr:x", text: "Quod sequitur legitur." }] };
    serve({ [A]: day(A, [el("mr:x", 1, "Romae sancti X."), el("mr:w", 2, "Sancti W.")]), [B]: b });
    vi.mocked(getElogium).mockResolvedValue(absent("mr:w"));
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} diff />);
    await screen.findByText("Sancti W.");
    expect(screen.getAllByRole("heading", { level: 2 }).length).toBeGreaterThan(0);
    expect(screen.queryByText("Quod sequitur legitur.")).not.toBeInTheDocument();
    expect(screen.queryByText(/Et alibi/)).not.toBeInTheDocument();
  });

  it("keeps the curators' notes of the eulogies shown", async () => {
    serve({
      [A]: day(A, [el("mr:0104-ferreolus-ucetiae", 4, "Sancti Ferreoli."), el("mr:x", 5, "Sancti X.")]),
      [B]: day(B, [el("mr:x", 1, "Sancti X, 1749."), el("mr:0220-eleutherius-et-socii", 3, "In Perside sancti Eleutherii.")]),
    });
    vi.mocked(getElogium).mockImplementation(async (id: string) => absent(id) as never);
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} diff />);
    await screen.findByText("Sancti Ferreoli.");
    expect(screen.queryByText("Sancti X.")).not.toBeInTheDocument();
    const notes = screen.getAllByRole("complementary", { name: "Editorial notes" });
    expect(notes.map((n) => n.closest("[data-side]")!.getAttribute("data-side"))).toEqual(["a", "b"]);
  });

  it("announces the outcome of the check in the same status line", async () => {
    serve({ [A]: day(A, [el("mr:x", 1, "Sancti X.")]), [B]: day(B, [el("mr:x", 2, "Sancti X antiqui.")]) });
    render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} diff />);
    expect(await screen.findByRole("status")).toHaveTextContent("Both editions print the same eulogies on this day.");
  });

  it("closes the sheet under its heading when the heading is all it draws", async () => {
    serve({ [A]: day(A, [el("mr:x", 1, "Sancti X.")]), [B]: day(B, [el("mr:x", 2, "Sancti X antiqui.")]) });
    const { container } = render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} diff />);
    await screen.findByText("Both editions print the same eulogies on this day.");
    const cell = container.querySelector('[data-row="1"][data-side="a"]')!;
    expect(cell).toHaveClass(styles.first);
    expect(cell).toHaveClass(styles.last);
  });

  it("keeps one status line mounted from loading to the outcome, so the outcome is announced", async () => {
    let resolveA!: (d: DayOut) => void;
    vi.mocked(getDay).mockImplementation((edition: string) =>
      edition === A ? new Promise<DayOut>((r) => { resolveA = r; }) : Promise.resolve(day(B, [el("mr:x", 2, "Sancti X antiqui.")])));
    const { container } = render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} diff />);
    const status = container.querySelector("[data-diff-status]")!;
    expect(status).not.toBeNull();
    expect(status).toHaveAttribute("role", "status");
    await act(async () => resolveA(day(A, [el("mr:x", 1, "Sancti X.")])));
    await waitFor(() => expect(status).toHaveTextContent("Both editions print the same eulogies on this day."));
    expect(status).toBeInTheDocument();
    expect(status).not.toHaveClass("empty:hidden");
  });

  it("stops saying it is checking when a side cannot be read", async () => {
    vi.mocked(getDay).mockImplementation(async (edition: string) => {
      if (edition === A) throw new ApiError(502, "API unreachable");
      return day(B, [el("mr:x", 2, "Sancti X antiqui.")]);
    });
    const { container } = render(<Spread a={A} b={B} editions={EDITIONS} mm={10} dd={4} signedIn={false} turn={null} diff />);
    await screen.findByRole("button", { name: "Retry" });
    const status = container.querySelector("[data-diff-status]")!;
    expect(status).toBeInTheDocument();
    expect(status).toHaveTextContent(/^$/);
  });
});
