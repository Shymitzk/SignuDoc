import { notFound } from "next/navigation";
import { connection } from "next/server";

import { AutoFirmaPilot } from "@/components/signing/autofirma-pilot";
import { autoFirmaCertificateFingerprint } from "@/lib/autofirma";

export default async function AutoFirmaPage() {
  await connection();

  if (!autoFirmaCertificateFingerprint()) {
    notFound();
  }

  return <AutoFirmaPilot />;
}
