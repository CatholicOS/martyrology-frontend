import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@/test/intl";
// The real Link, with its prefetch setting shown as data-prefetch, so tests can see it.
vi.mock("@/i18n/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/i18n/navigation")>();
  const Link = (p: React.ComponentProps<typeof actual.Link>) => <actual.Link {...p} data-prefetch={p.prefetch === undefined ? undefined : String(p.prefetch)} />;
  return { ...actual, Link };
});
import CuratorNotes from "@/components/CuratorNotes";

describe("CuratorNotes", () => {
  it("links the IDs a note names to their eulogies", () => {
    render(
      <CuratorNotes
        edition="martyrologium_romanum_1749"
        notes={[{ id: "mr:0220-eleutherius-et-socii", mark: "†", note: "Probably mr:0218-sadoth-et-socii.",
          anchor: "note-x", markAnchor: "note-x-mark", at: 0 }]}
      />,
    );
    expect(screen.getByRole("link", { name: "mr:0218-sadoth-et-socii" })).toHaveAttribute(
      "href", "/en/read/martyrologium_romanum_2004/02/18#mr:0218-sadoth-et-socii",
    );
  });

  it("does not prefetch the eulogies its notes link to", () => {
    // A day's notes can name many eulogies on other days: prefetching them all tripped the site's rate limit.
    render(
      <CuratorNotes
        edition="martyrologium_romanum_1749"
        notes={[{ id: "mr:0220-eleutherius-et-socii", mark: "†", note: "Probably mr:0218-sadoth-et-socii.",
          anchor: "note-x", markAnchor: "note-x-mark", at: 0 }]}
      />,
    );
    expect(screen.getByRole("link", { name: "mr:0218-sadoth-et-socii" })).toHaveAttribute("data-prefetch", "false");
  });

  it("links a Wikidata QID to its item in a new tab", () => {
    render(
      <CuratorNotes
        edition="martyrologium_romanum_2004"
        notes={[{ id: "mr:0930-gregorius-illuminator", mark: "†", note: "On Mount Sepuh (Q47530516).",
          anchor: "note-y", markAnchor: "note-y-mark", at: 0 }]}
      />,
    );
    const link = screen.getByRole("link", { name: "Q47530516" });
    expect(link).toHaveAttribute("href", "https://www.wikidata.org/wiki/Q47530516");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
  });

  // The router changes a hash through the History API, which sends no hashchange: the reader would not hear it.
  describe("a link to another eulogy of the open day", () => {
    const DAY = "/en/read/martyrologium_romanum_2004/02/18";
    const note = (n: string) => (
      <CuratorNotes
        edition="martyrologium_romanum_2004"
        notes={[{ id: "mr:0218-x", mark: "†", note: n, anchor: "note-z", markAnchor: "note-z-mark", at: 0 }]}
      />
    );

    it("sets the address's hash, so the reader hears a hashchange", () => {
      window.history.replaceState(null, "", `${DAY}#mr:0218-x/someone`);
      const heard = vi.fn();
      window.addEventListener("hashchange", heard);
      render(note("See mr:0218-sadoth-et-socii."));
      const link = screen.getByRole("link", { name: "mr:0218-sadoth-et-socii" });
      expect(fireEvent.click(link)).toBe(false); // the router's navigation is not run
      expect(window.location.hash).toBe("#mr:0218-sadoth-et-socii");
      return new Promise<void>((done) => setTimeout(() => {
        expect(heard).toHaveBeenCalled();
        window.removeEventListener("hashchange", heard);
        window.history.replaceState(null, "", "/");
        done();
      }, 0));
    });

    it("sends a hashchange when the address already names it, so it is found again", () => {
      window.history.replaceState(null, "", `${DAY}#mr:0218-sadoth-et-socii`);
      const heard = vi.fn();
      window.addEventListener("hashchange", heard);
      render(note("See mr:0218-sadoth-et-socii."));
      fireEvent.click(screen.getByRole("link", { name: "mr:0218-sadoth-et-socii" }));
      expect(heard).toHaveBeenCalledTimes(1);
      window.removeEventListener("hashchange", heard);
      window.history.replaceState(null, "", "/");
    });

    it("leaves a click that opens a new tab to the browser", () => {
      window.history.replaceState(null, "", `${DAY}#mr:0218-x`);
      render(note("See mr:0218-sadoth-et-socii."));
      fireEvent.click(screen.getByRole("link", { name: "mr:0218-sadoth-et-socii" }), { ctrlKey: true });
      expect(window.location.hash).toBe("#mr:0218-x");
      window.history.replaceState(null, "", "/");
    });
  });
});
