"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import DayPage from "@/components/DayPage";
import DayStatus from "@/components/DayStatus";
import { LinkedPerson, MarkupProvider } from "@/components/markup/Markup";
import ReaderBar from "@/components/ReaderBar";
import Spread from "@/components/Spread";
import styles from "@/components/page.module.css";
import { getAccess, getCatalog, getEditions } from "@/lib/api";
import { dateHeading, dayPath, nextDay, prevDay, type Day, type Lang } from "@/lib/calendar";
import { editionLang, editionTitle, shelfState, sortForShelf, titleCase } from "@/lib/editions";
import { hasMentions } from "@/lib/mentions";
import { getSnapshot } from "@/lib/snapshot";
import { SUBJECT_LANGS, subjectFor, subjectOptions, type SubjectOption } from "@/lib/subjects";
import type { AccessMap, EditionOut } from "@/lib/types";
import { useDay } from "@/lib/use-day";
import { useMarkupSwitch } from "@/lib/use-reader-switch";
import { useShowIds } from "@/lib/use-show-ids";

const SWIPE_PX = 50;

// The whole strip beside the page turns it; the arrow is pinned near the top
// (sticky) so it keeps its place whatever the day's length. On phones the strips take no
// space (swipe turns the page there): visually hidden, they stay for screen readers and
// keyboards, and show while focused.
const STRIP =
  "group flex w-10 shrink-0 cursor-pointer justify-center rounded sm:w-16 " +
  "max-sm:sr-only max-sm:focus-visible:not-sr-only " +
  "hover:bg-[#8b1a1f]/5 focus-visible:bg-[#8b1a1f]/5 dark:hover:bg-red-300/10 dark:focus-visible:bg-red-300/10";
const ARROW =
  "sticky top-20 mt-6 h-fit text-3xl text-[#8b1a1f] opacity-60 group-hover:opacity-100 " +
  "group-focus-visible:opacity-100 dark:text-red-300 dark:opacity-100";

type Turn = "next" | "prev" | null;

// Next remounts the page when the day changes, so the turn direction and the
// edition list must survive the remount. Written only from browser handlers/effects.
let pendingTurn: Turn = null;
let pendingFocus: string | null = null;
let cached: { editions: EditionOut[]; access: AccessMap | null } | null = null;
// The eulogy a subject search went to, found once its page is drawn.
let pendingTarget: string | null = null;
// Each book's subject-search options, by "edition/locale".
const subjectsCache = new Map<string, SubjectOption[]>();

/** Test-only: clears the module state shared between Reader instances. */
export function __resetReaderState() {
  pendingTurn = null;
  pendingFocus = null;
  pendingTarget = null;
  cached = null;
  subjectsCache.clear();
}

const FOUND_MS = 2400;

/** A crmedr person ID (`mr:…/<person slug>`): the eulogy's ID, "/", the person's slug. */
function isPersonId(id: string): boolean {
  return id.startsWith("mr:") && id.includes("/");
}

/** How long a person link waits for the person's marks before it settles for their eulogy (a person not marked). */
const PERSON_WAIT_MS = 1500;
/** How soon after the reader's input a scroll is theirs: the first one decides (a drag's later ones do not matter). */
const SCROLL_INTENT_MS = 250;

/** The eulogy (`#mr:…`), a person in it (`#mr:…/<person slug>`), curator's note (`#note-…`) or printed footnote (`#fn-…`) a link names in the address, if any. */
function hashId(): string | null {
  if (typeof window === "undefined") return null;
  let id: string;
  try {
    id = decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return null; // not percent-decodable: names nothing, so a person it replaced is let go
  }
  return id.startsWith("mr:") || isNoteId(id) || isFootnoteId(id) ? id : null;
}

/** A printed footnote's element id: always drawn, so nothing needs switching on. */
function isFootnoteId(id: string): boolean {
  return id.startsWith("fn-");
}

/** A curator's note's element id: the notes are drawn only while the IDs are shown. */
function isNoteId(id: string): boolean {
  return id.startsWith("note-");
}

/**
 * Scroll to the eulogy, note or footnote and mark it briefly; false while it is not drawn yet. For a person,
 * scroll to their first mark, washing the eulogy: in the eulogy's text, else anywhere on the page (its printed
 * footnotes, the other column of a spread); false while no mark is drawn, unless `settle` (the marks have had
 * their time): then the eulogy alone. Focus goes where the scroll does: to the eulogy, or, for a mark outside
 * it, to what holds the mark (its printed footnote, the other column's eulogy), never to the mark itself, whose
 * focus would light every person its words name. With `lead` false (the reader has moved on since the link) neither the scroll
 * nor the focus moves: the eulogy is only washed, and the person's marks are tinted all the same.
 */
function reveal(root: HTMLElement, id: string, settle = false, lead = true): boolean {
  const eulogyId = isPersonId(id) ? id.slice(0, id.indexOf("/")) : id;
  const el = isNoteId(id) || isFootnoteId(id)
    ? [...root.querySelectorAll<HTMLElement>("[id]")].find((n) => n.id === id)
    : [...root.querySelectorAll<HTMLElement>("[data-eulogy-id]")].find((n) => n.dataset.eulogyId === eulogyId);
  if (!el) return false;
  const names = (n: HTMLElement) => n.dataset.person!.split(" ").includes(id);
  const mark = isPersonId(id)
    ? [...el.querySelectorAll<HTMLElement>("[data-person]")].find(names)
      ?? [...root.querySelectorAll<HTMLElement>("[data-person]")].find(names)
    : undefined;
  if (isPersonId(id) && !mark && !settle) return false;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (lead) (mark ?? el).scrollIntoView?.({ block: "center", behavior: still ? "auto" : "smooth" });
  if (lead) {
    const to = (mark && !el.contains(mark) ? mark.parentElement?.closest<HTMLElement>("[data-eulogy-id], li") : null) ?? el;
    if (to.tabIndex < 0) to.tabIndex = -1; // a paragraph or a footnote: focusable by script alone
    to.focus({ preventScroll: true });
  }
  el.removeAttribute("data-found");
  void el.offsetWidth; // restart the wash when the same eulogy is found again
  el.setAttribute("data-found", "");
  window.setTimeout(() => el.removeAttribute("data-found"), FOUND_MS);
  return true;
}

/**
 * One day's page; keyed by the parent on edition/day so each turn starts fresh in "loading", and with the
 * markup's provider (`markup`: "Annotations" is on) mounted afresh, so no popup outlives its day.
 */
function DayView({
  edition, mm, dd, lang, title, signedIn, turn, showIds, onMentions, markup,
}: {
  edition: string; mm: number; dd: number; lang: Lang; title: string; signedIn: boolean; turn: Turn; showIds: boolean;
  onMentions: (has: boolean) => void; markup: boolean;
}) {
  const { state, retry } = useDay(edition, mm, dd);
  const ready = state.kind === "ready" ? state.day : null;
  // A day still loading, locked or failed names no one: the switch hides until a page with mentions is drawn.
  useEffect(() => onMentions(ready !== null && hasMentions(ready.elogia)), [ready, onMentions]);
  if (state.kind !== "ready") {
    return <DayStatus state={state} retry={retry} title={title} signedIn={signedIn} mm={mm} dd={dd} />;
  }
  return (
    <div className={turn === "next" ? styles.turnNext : turn === "prev" ? styles.turnPrev : undefined}>
      <MarkupProvider on={markup} langs={{ [edition]: lang }} page={{ edition, with: null }}>
        <DayPage day={state.day} heading={dateHeading({ mm, dd }, lang)} lang={lang} edition={edition} showIds={showIds} />
      </MarkupProvider>
    </div>
  );
}

function isFormField(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || ["SELECT", "INPUT", "TEXTAREA"].includes(t.tagName));
}

/** The keys that scroll the page: Space only off a control that it presses instead (a link lets it scroll). */
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);
function scrollsPage(e: KeyboardEvent): boolean {
  if (isFormField(e.target)) return false;
  if (e.key === " ") return !(e.target instanceof HTMLElement && e.target.closest("button, [role=button], [role=switch]"));
  return SCROLL_KEYS.has(e.key);
}

export default function Reader({
  edition, mm, dd, signedIn, withEdition = null, diff: diffAsked = false,
}: {
  edition: string; mm: number; dd: number; signedIn: boolean; withEdition?: string | null;
  /** The comparison shows only the eulogies that differ by ID (`diff=1`, only with `withEdition`). */
  diff?: boolean;
}) {
  const t = useTranslations("Reader");
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const day = useMemo<Day>(() => ({ mm, dd }), [mm, dd]);
  const [editions, setEditions] = useState<EditionOut[]>(() => cached?.editions ?? []);
  const [access, setAccess] = useState<AccessMap | null>(() => cached?.access ?? null);
  const [turn] = useState<Turn>(() => pendingTurn);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const pages = useRef<HTMLDivElement>(null);
  // A fresh object per search, so finding the same eulogy twice scrolls to it again.
  const [target, setTarget] = useState<{ id: string } | null>(() => (pendingTarget ? { id: pendingTarget } : null));
  const [showIds, setShowIds] = useShowIds();
  // The diff view asked for (diff=1), unless an edition of the pairing is known to be unaligned: it has no diff.
  // Before the editions load it is kept, so navigating meanwhile does not drop it.
  const diff = diffAsked && !!withEdition && ![edition, withEdition].some((id) => editions.find((e) => e.edition_id === id)?.aligned === false);
  const [markup, setMarkup] = useMarkupSwitch();
  // Whether the day on screen names anyone or anywhere (either column of a spread): the switch shows only then.
  const [named, setNamed] = useState(false);

  // A link to a curator's note shows the IDs, which draws the notes, so the note can be found.
  useEffect(() => {
    if (target && isNoteId(target.id)) setShowIds(true);
  }, [target, setShowIds]);
  // The person the address names, whose marks stay tinted until another link is followed. A person link shows
  // the annotations, which draw the person's marks, for as long as it is followed, without changing the reader's
  // saved choice; switching them off lets go of the link.
  const linked = target && isPersonId(target.id) ? target.id : null;
  const annotated = markup || linked !== null;
  const onAnnotations = useCallback((on: boolean) => {
    if (!on) setTarget((t) => (t && isPersonId(t.id) ? null : t));
    setMarkup(on);
  }, [setMarkup]);

  const navigated = useRef(false);

  // The address's eulogy, note or footnote is read once the page is mounted, not while it renders:
  // a client-side navigation (a link from an index) puts the new address in place only after the
  // render. A search's pending target, set before the navigation, comes first.
  // A link to a eulogy on the open day (a curator's note naming another ID) only changes the hash: NoteText sets
  // it as a plain anchor would, since the router's History API change sends no hashchange.
  useEffect(() => {
    let live = true;
    const onHash = () => {
      const id = hashId();
      // An address that names nothing (Back past a link on the same day) lets go of the person it named.
      if (live) setTarget(id ? { id } : (t) => (t && isPersonId(t.id) ? null : t));
    };
    if (!pendingTarget) queueMicrotask(onHash);
    window.addEventListener("hashchange", onHash);
    return () => {
      live = false;
      window.removeEventListener("hashchange", onHash);
    };
  }, []);

  useEffect(() => {
    pendingTarget = null; // consumed by the initialiser above
    pendingTurn = null; // consumed by the initialiser above
    // Next remounts the page on a day change, which drops focus to <body>.
    const id = pendingFocus;
    pendingFocus = null;
    if (id) document.getElementById(id)?.focus();
  }, []);

  useEffect(() => {
    if (cached) return;
    let cancelled = false;
    Promise.all([getEditions(), getAccess().catch(() => null)]).then(
      ([eds, acc]) => {
        if (cancelled) return;
        const sorted = sortForShelf(eds);
        cached = { editions: sorted, access: acc };
        setEditions(sorted);
        setAccess(acc);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // Every navigation goes through here: one push per remount, focus and turn handed to the next page.
  const navigate = useCallback(
    (path: string, direction: Turn = null, focusId: string | null = null) => {
      if (navigated.current) return;
      navigated.current = true;
      pendingTurn = direction;
      pendingFocus = focusId;
      router.push(path);
    },
    [router],
  );

  const go = useCallback(
    (d: Day, direction: Turn = null, focusId: string | null = null) => {
      if (d.mm === mm && d.dd === dd) return; // same URL: Next would not remount, leaving the guard stuck
      navigate(dayPath(edition, d, withEdition, diff), direction, focusId);
    },
    [navigate, edition, withEdition, diff, mm, dd],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
      if (isFormField(e.target)) return;
      if (e.key === "ArrowRight") go(nextDay(day), "next");
      if (e.key === "ArrowLeft") go(prevDay(day), "prev");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [day, go]);

  // The page may still be loading, or be retried after an error: watch for the eulogy until it is drawn.
  useEffect(() => {
    const root = pages.current;
    if (!target || !root) return;
    if (reveal(root, target.id)) return;
    // A person whose marks never come (the edition does not name them) is found by their eulogy, once the
    // marks have had their time; the watch goes on after that, for a mark a sheet draws later (one retried
    // after an error, in the compare view), which is then scrolled to.
    // A person link's deferred reveal scrolls and focuses only while the link still leads: the focus is where
    // the link left it, or nowhere (on the body, as after a Retry button that is gone), and the reader has not
    // scrolled; a reader who has taken a control or moved the page since keeps it, and their view. A eulogy, a
    // note or a footnote (a link, a search) is jumped to whenever it is drawn, as before person links.
    let settled = false; // the marks have had their time
    let fellBack = false; // and the eulogy was found in their place
    let held = document.activeElement; // what had the focus when the link last moved it
    // The reader scrolled the page themselves: the page scrolled just after their wheel, touch or a key that
    // scrolls, or while they held a press on the page's scrollbar (on the root element, as browsers send it;
    // a drag may start long after the press). Input that moves nothing (a wheel at the top) does not count,
    // nor a key or a click that resumes the link (Retry), nor the link's own scrolls, which follow no such
    // input: the fallback forgets the input before it scrolls.
    const person = isPersonId(target.id);
    let moved = false;
    let intent = 0; // when the reader last gave input that scrolls
    let pressed = false; // a press on the scrollbar is held
    const onIntent = () => { intent = performance.now(); };
    const onKey = (e: KeyboardEvent) => { if (scrollsPage(e)) onIntent(); };
    const onPress = (e: PointerEvent) => { if (e.target === document.documentElement) pressed = true; };
    const onRelease = () => { pressed = false; };
    const onScroll = () => {
      if (pressed || (intent && performance.now() - intent < SCROLL_INTENT_MS)) moved = true;
    };
    const MOVES = ["wheel", "touchmove"] as const;
    const RELEASES = ["pointerup", "pointercancel"] as const;
    if (person) {
      MOVES.forEach((t) => window.addEventListener(t, onIntent, { passive: true }));
      window.addEventListener("keydown", onKey);
      window.addEventListener("pointerdown", onPress);
      RELEASES.forEach((t) => window.addEventListener(t, onRelease));
      window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    }
    const leads = () => !person
      || (!moved && (document.activeElement === held || document.activeElement === document.body));
    let settle: number | undefined;
    const fallBack = () => {
      const lead = leads();
      if (lead) intent = 0; // the scroll that follows is the link's, not the reader's
      fellBack = reveal(root, target.id, true, lead);
      if (fellBack && lead) held = document.activeElement;
    };
    const watch = new MutationObserver(() => {
      if (reveal(root, target.id, false, leads())) {
        watch.disconnect();
        window.clearTimeout(settle); // found: the fallback must not scroll or take the focus again
      } else if (settled && !fellBack) {
        fallBack();
      }
    });
    watch.observe(root, { childList: true, subtree: true });
    if (isPersonId(target.id)) {
      settle = window.setTimeout(() => {
        settled = true;
        fallBack();
      }, PERSON_WAIT_MS);
    }
    return () => {
      watch.disconnect();
      window.clearTimeout(settle);
      MOVES.forEach((t) => window.removeEventListener(t, onIntent));
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPress);
      RELEASES.forEach((t) => window.removeEventListener(t, onRelease));
      window.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [target]);

  const current = editions.find((e) => e.edition_id === edition);
  const lang = current ? editionLang(current) : "la";
  const subjectsKey = current ? `${edition}/${lang}/${locale}` : null;
  const [subjects, setSubjects] = useState<{ key: string; options: SubjectOption[] } | null>(null);
  const subjectsNow = subjectsKey
    ? (subjectsCache.get(subjectsKey) ?? (subjects?.key === subjectsKey ? subjects.options : null))
    : null;

  useEffect(() => {
    if (!subjectsKey || subjectsCache.has(subjectsKey)) return;
    let cancelled = false;
    getCatalog(edition, lang).then(
      (catalog) => {
        // Labelled in the interface language, searched in every language crmedr publishes and the
        // edition's own ("Ioannes a Cruce" finds "Saint John of the Cross").
        const options = subjectOptions(
          catalog,
          format,
          (id, own) => subjectFor(getSnapshot()[id]?.subject, locale, own),
          (id, own) => [own, ...SUBJECT_LANGS.map((l) => getSnapshot()[id]?.subject?.[l] ?? "")],
        );
        subjectsCache.set(subjectsKey, options);
        if (!cancelled) setSubjects({ key: subjectsKey, options });
      },
      () => undefined, // no search for this book
    );
    return () => {
      cancelled = true;
    };
  }, [subjectsKey, edition, lang, format, locale]);

  const title = current ? `${titleCase(editionTitle(current))} ${current.year}` : edition;
  const books = useMemo(() => {
    const options = editions
      .filter((e) => shelfState(e, access) === "open")
      .map((e) => ({ id: e.edition_id, label: `${titleCase(editionTitle(e))} ${e.year}` }));
    if (options.some((o) => o.id === edition)) return options;
    // The current book is locked, or the list is still loading or failed to load:
    // keep it as the first option so the select always shows what is open.
    return [{ id: edition, label: title }, ...options];
  }, [editions, access, edition, title]);
  const compareBooks = useMemo(() => {
    const others = books.filter((b) => b.id !== edition);
    if (!withEdition || others.some((b) => b.id === withEdition)) return others;
    // The second book is locked or not listed yet: keep it selectable so the select shows it.
    const meta = editions.find((e) => e.edition_id === withEdition);
    return [...others, { id: withEdition, label: meta ? `${titleCase(editionTitle(meta))} ${meta.year}` : withEdition }];
  }, [books, edition, withEdition, editions]);

  // The diff view needs a second edition, and both editions known to be aligned to canonical IDs.
  const diffAvailable =
    !!withEdition &&
    [edition, withEdition].every((id) => {
      const meta = editions.find((e) => e.edition_id === id);
      return !!meta && meta.aligned !== false;
    });

  return (
    <div>
      <ReaderBar
        edition={edition}
        day={day}
        books={books}
        onGo={(d, focusId) => go(d, null, focusId)}
        onSwitch={(id, focusId) => {
          if (id === edition) return;
          navigate(dayPath(id, day, id === withEdition ? null : withEdition, diff), null, focusId);
        }}
        compareWith={withEdition}
        compareBooks={compareBooks}
        onCompare={(id, focusId) => {
          if (id === withEdition) return;
          // Another second edition keeps the diff view; closing the comparison (null) drops it.
          navigate(dayPath(edition, day, id, diff), null, focusId);
        }}
        onSwap={() => {
          if (withEdition) navigate(dayPath(withEdition, day, edition, diff), null, "reader-swap");
        }}
        subjects={subjectsNow}
        onFind={(o) => {
          // The diff view may hide the eulogy found: going to it leaves that view, on this day as on another.
          if (diff) {
            pendingTarget = o.id;
            navigate(dayPath(edition, o.day, withEdition));
          } else if (o.day.mm === mm && o.day.dd === dd) setTarget({ id: o.id });
          else {
            pendingTarget = o.id;
            go(o.day);
          }
        }}
        showIds={showIds}
        onShowIds={setShowIds}
        markupAvailable={named}
        markup={annotated}
        onMarkup={onAnnotations}
        diffAvailable={diffAvailable}
        diff={diff}
        onDiff={(on) => navigate(dayPath(edition, day, withEdition, on), null, "reader-diff")}
      />
      <div
        className="flex items-stretch gap-2"
        onTouchStart={(e) => {
          touch.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
        }}
        onTouchEnd={(e) => {
          const start = touch.current;
          touch.current = null;
          if (!start || e.changedTouches.length !== 1) return;
          const dx = e.changedTouches[0].clientX - start.x;
          const dy = e.changedTouches[0].clientY - start.y;
          if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) <= 1.5 * Math.abs(dy)) return;
          if (dx < 0) go(nextDay(day), "next");
          else go(prevDay(day), "prev");
        }}
      >
        <button type="button" id="reader-prev" aria-label={t("prevDay")} data-strip="true" className={STRIP} onClick={() => go(prevDay(day), "prev", "reader-prev")}>
          <span aria-hidden className={ARROW}>‹</span>
        </button>
        <div ref={pages} className="flex-1">
          <LinkedPerson.Provider value={linked}>
          {withEdition ? (
            /* key resets both sheets' loading state for each pairing/day */
            <Spread
              key={`${edition}+${withEdition}/${mm}/${dd}`}
              a={edition}
              b={withEdition}
              editions={editions}
              mm={mm}
              dd={dd}
              signedIn={signedIn}
              turn={turn}
              showIds={showIds}
              onMentions={setNamed}
              markup={annotated}
              diff={diff}
            />
          ) : (
            /* key resets DayView's loading state for each day/edition */
            <DayView
              key={`${edition}/${mm}/${dd}`}
              edition={edition}
              mm={mm}
              dd={dd}
              lang={lang}
              title={title}
              signedIn={signedIn}
              turn={turn}
              showIds={showIds}
              onMentions={setNamed}
              markup={annotated}
            />
          )}
          </LinkedPerson.Provider>
        </div>
        <button type="button" id="reader-next" aria-label={t("nextDay")} data-strip="true" className={STRIP} onClick={() => go(nextDay(day), "next", "reader-next")}>
          <span aria-hidden className={ARROW}>›</span>
        </button>
      </div>
    </div>
  );
}
