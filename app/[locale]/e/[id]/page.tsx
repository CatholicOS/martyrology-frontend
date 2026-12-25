import { notFound } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import { redirect } from "@/i18n/navigation";
import { eulogyPath, personPath } from "@/lib/note-links";

type Params = Promise<{ locale: string; id: string }>;

/**
 * A eulogy's permanent link, /e/<registry ID> (e.g. /e/mr:0101-almachius-romae): it opens the eulogy's day in the
 * 2004 Latin edition, or a deprecated ID's own edition, with the reader scrolled to it. External databases link
 * here, since their link templates hold only the ID. An ID the registry does not know is a 404. A person ID whose
 * "/" a link template percent-encoded (mr:…%2Ffelix-2) arrives here as one segment: it opens as /e/<eulogy>/<person>.
 */
export default async function EulogyRoute({ params }: { params: Params }) {
  const { locale, id } = await params;
  let decoded: string;
  try {
    decoded = decodeURIComponent(id);
  } catch {
    notFound();
  }
  const href = decoded.includes("/") ? personPath(decoded) : eulogyPath(decoded);
  if (!href) notFound();
  redirect({ href, locale: locale as Locale });
}
