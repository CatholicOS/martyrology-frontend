import { describe, it, expect, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));
vi.mock("@/i18n/navigation", () => ({
  redirect: ({ href, locale }: { href: string; locale: string }) => { throw new Error(`NEXT_REDIRECT ${locale} ${href}`); },
}));

import PersonRoute from "@/app/[locale]/e/[id]/[person]/page";

const route = (id: string, person: string, locale = "it") =>
  PersonRoute({ params: Promise.resolve({ locale, id, person }) });

describe("/e/<eulogy ID>/<person slug>", () => {
  it("opens the eulogy's day with the person's ID as the hash", async () => {
    await expect(route("mr:0212-martyres-abitinenses", "felix-2")).rejects.toThrow(
      "NEXT_REDIRECT it /read/martyrologium_romanum_2004/02/12#mr:0212-martyres-abitinenses/felix-2",
    );
  });

  it("reads an ID whose colon arrives percent-encoded", async () => {
    await expect(route("mr%3A0212-martyres-abitinenses", "saturninus-iunior", "en")).rejects.toThrow(
      "NEXT_REDIRECT en /read/martyrologium_romanum_2004/02/12#mr:0212-martyres-abitinenses/saturninus-iunior",
    );
  });

  it("404s on an unknown eulogy, a slug that is not one, or a bad encoding", async () => {
    await expect(route("mr:0101-nemo", "felix")).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(route("mr:0212-martyres-abitinenses", "Felix")).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(route("mr:0212-martyres-abitinenses", "%E0%A4%A")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
