import { describe, it, expect, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));
vi.mock("@/i18n/navigation", () => ({
  redirect: ({ href, locale }: { href: string; locale: string }) => { throw new Error(`NEXT_REDIRECT ${locale} ${href}`); },
}));

import EulogyRoute from "@/app/[locale]/e/[id]/page";

const route = (id: string, locale = "it") => EulogyRoute({ params: Promise.resolve({ locale, id }) });

describe("/e/<id>", () => {
  it("opens a current eulogy on its day in the 2004 Latin edition, scrolled to it", async () => {
    await expect(route("mr:0101-almachius-romae")).rejects.toThrow(
      "NEXT_REDIRECT it /read/martyrologium_romanum_2004/01/01#mr:0101-almachius-romae",
    );
  });

  it("reads an ID whose colon arrives percent-encoded", async () => {
    await expect(route("mr%3A0101-almachius-romae", "en")).rejects.toThrow(
      "NEXT_REDIRECT en /read/martyrologium_romanum_2004/01/01#mr:0101-almachius-romae",
    );
  });

  it("opens a person ID whose slash arrives percent-encoded as the person's link", async () => {
    await expect(route("mr%3A0212-martyres-abitinenses%2Ffelix-2")).rejects.toThrow(
      "NEXT_REDIRECT it /read/martyrologium_romanum_2004/02/12#mr:0212-martyres-abitinenses/felix-2",
    );
  });

  it("opens a deprecated ID in the edition it is attested in", async () => {
    await expect(route("mr:0101-circumcisio-domini")).rejects.toThrow(
      "NEXT_REDIRECT it /read/martyrologium_romanum_1749/01/01#mr:0101-circumcisio-domini",
    );
  });

  it("404s on an ID the registry does not know, or one that is not an ID", async () => {
    await expect(route("mr:0101-nemo")).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(route("constructor")).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(route("%E0%A4%A")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
