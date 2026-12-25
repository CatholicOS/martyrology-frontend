import { notFound } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import { redirect } from "@/i18n/navigation";
import { personPath } from "@/lib/note-links";

type Params = Promise<{ locale: string; id: string; person: string }>;

/**
 * A person's permanent link, /e/<crmedr person ID> (e.g. /e/mr:0212-martyres-abitinenses/felix-2): it opens the
 * eulogy's day as /e/<id> does, scrolled to the person, with the annotations on and the person's names tinted in
 * the text and footnotes, so that one of several persons of one name is told apart. External databases (Cathopedia)
 * link here, since their link templates hold only the ID. A eulogy the registry does not know is a 404.
 */
export default async function PersonRoute({ params }: { params: Params }) {
  const { locale, id, person } = await params;
  let decoded: string;
  try {
    decoded = `${decodeURIComponent(id)}/${decodeURIComponent(person)}`;
  } catch {
    notFound();
  }
  const href = personPath(decoded);
  if (!href) notFound();
  redirect({ href, locale: locale as Locale });
}
