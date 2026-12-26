import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import Reader from "@/components/Reader";
import { dayPath, parseDay } from "@/lib/calendar";
import type { Metadata } from "next";
import { editionExists, editionMeta } from "@/lib/server-editions";
import { getViewer } from "@/lib/viewer";

type Params = Promise<{ locale: string; edition: string; mm: string; dd: string }>;
type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

/** The raw `?with=`: undefined when absent; a repeated or empty one is not a single edition id. */
async function rawWith(searchParams?: SearchParams): Promise<string | string[] | undefined> {
  return (await searchParams)?.with;
}

/** The second edition of a pairing (`?with=`); null for no pairing, or for a value that is not a single id. */
async function withParam(searchParams?: SearchParams): Promise<string | null> {
  const w = await rawWith(searchParams);
  return typeof w === "string" && w ? w : null;
}

const named = (meta: { title: string; year: number } | null, id: string) => (meta ? `${meta.title} ${meta.year}` : id);

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams?: SearchParams }): Promise<Metadata> {
  const { locale, edition, mm, dd } = await params;
  const day = parseDay(mm, dd);
  if (!day) return { title: "Martyrologium" };
  const t = await getTranslations({ locale: locale as Locale, namespace: "Metadata" });
  const format = await getFormatter({ locale: locale as Locale });
  const w = await withParam(searchParams);
  const books = [named(await editionMeta(edition), edition)];
  if (w && w !== edition) books.push(named(await editionMeta(w), w));
  return { title: t("dayTitle", { day: day.dd, month: format.dateTime(new Date(Date.UTC(2000, day.mm - 1, day.dd)), { month: "long", timeZone: "UTC" }), books: books.join(" | ") }) };
}

export default async function DayRoute({ params, searchParams }: { params: Params; searchParams?: SearchParams }) {
  const { locale, edition, mm, dd } = await params;
  setRequestLocale(locale as Locale);
  const day = parseDay(mm, dd);
  if (!day || !(await editionExists(edition))) notFound();
  const w = await withParam(searchParams);
  // A `with` that is present but not a single known edition other than this one is dropped from the URL.
  const present = (await rawWith(searchParams)) !== undefined;
  if (present && (w === null || w === edition || !(await editionExists(w)))) redirect({ href: dayPath(edition, day), locale: locale as Locale });
  // The comparison's diff view ("Differences only"): only `diff=1`, and only with a pairing.
  const diff = w !== null && (await searchParams)?.diff === "1";
  const viewer = await getViewer();
  return (
    // Phones: no side margin, the page runs edge to edge (the reader bar keeps its own inset).
    <main className={w ? "mx-auto max-w-7xl py-4 sm:p-4" : "mx-auto max-w-5xl py-4 sm:p-4"}>
      {/* key: remount on every navigation, query-only ones included; Reader's navigation guard and turn snapshot assume it */}
      <Reader key={`${edition}/${mm}/${dd}?with=${w ?? ""}${diff ? "&diff=1" : ""}`} edition={edition} mm={day.mm} dd={day.dd} signedIn={viewer.signedIn} withEdition={w} diff={diff} />
    </main>
  );
}
