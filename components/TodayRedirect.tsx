"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { dayPath, todayLocal } from "@/lib/calendar";

/** "Today" depends on the reader's timezone, so it is decided in the browser. `withEdition`: the comparison to open it with; `diff`: its diff view. */
export default function TodayRedirect({ edition, withEdition = null, diff = false }: { edition: string; withEdition?: string | null; diff?: boolean }) {
  const router = useRouter();
  const t = useTranslations("Home");
  useEffect(() => {
    router.replace(dayPath(edition, todayLocal(), withEdition, diff));
  }, [router, edition, withEdition, diff]);
  return <p className="mt-10 text-center text-slate-500">{t("openingToday")}</p>;
}
