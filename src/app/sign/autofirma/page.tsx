import { notFound } from "next/navigation";
import { connection } from "next/server";

import { AutoFirmaPilot } from "@/components/signing/autofirma-pilot";
import { autoFirmaCertificateFingerprint } from "@/lib/autofirma";

export default async function AutoFirmaPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  await connection();

  if (!autoFirmaCertificateFingerprint()) {
    notFound();
  }

  return (
    <AutoFirmaPilot locale={(await searchParams).lang === "en" ? "en" : "es"} />
  );
}
