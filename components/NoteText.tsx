"use client";

import type { MouseEvent } from "react";
import { Link } from "@/i18n/navigation";
import { isExternal, noteParts } from "@/lib/note-links";

/**
 * A link to the page already open, changing only the hash (a curator's note naming another eulogy of the day):
 * set as the address's hash, as a plain anchor would, so the reader hears the hashchange. The router changes the
 * address through the History API, which sends none: the reader would neither find the eulogy nor let go of a
 * person a link highlighted.
 */
function sameDayHash(e: MouseEvent<HTMLAnchorElement>) {
  if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; // a new tab or window
  const to = new URL(e.currentTarget.href, window.location.href);
  const here = window.location;
  if (to.origin !== here.origin || to.pathname !== here.pathname || to.search !== here.search || !to.hash) return;
  e.preventDefault();
  if (to.hash === here.hash) window.dispatchEvent(new HashChangeEvent("hashchange")); // found again
  else here.hash = to.hash;
}

/** A curator's note with the eulogies it names linked in the reader, and its Wikidata items in a new tab. */
export default function NoteText({ note, edition }: { note: string; edition: string }) {
  return noteParts(note, edition).map((p, i) =>
    !p.href ? (
      <span key={i}>{p.text}</span>
    ) : isExternal(p.href) ? (
      <a key={i} href={p.href} target="_blank" rel="noreferrer" className="underline">
        {p.text}
      </a>
    ) : (
      // Not prefetched: a day's notes can name many eulogies, and prefetching them all tripped the site's rate limit.
      <Link key={i} href={p.href} prefetch={false} className="underline" onClick={sameDayHash}>
        {p.text}
      </Link>
    ),
  );
}
