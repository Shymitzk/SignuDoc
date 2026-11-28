"use client";

import { AUTOFIRMA_PORTS } from "@/lib/autofirma";

type AutoScript = {
  cargarAppAfirma(): void;
  setPortRange(min: number, max: number): void;
  setStickySignatory(sticky: boolean): void;
  selectCertificate(
    params: string,
    success: (der: string) => void,
    failure: () => void,
  ): void;
  sign(
    digest: string,
    algorithm: string,
    format: string,
    parameters: string,
    success: (cms: string) => void,
    failure: () => void,
  ): void;
};

export function getAutoScript() {
  return (window as Window & { AutoScript?: AutoScript }).AutoScript;
}

export function initAutoScript(autoScript: AutoScript, noSticky = false) {
  autoScript.setPortRange(AUTOFIRMA_PORTS[0], AUTOFIRMA_PORTS[4]);
  autoScript.cargarAppAfirma();
  if (noSticky) autoScript.setStickySignatory(false);
}

export async function selectAutoFirmaCertificate(): Promise<string> {
  const autoScript = getAutoScript();
  if (!autoScript) throw new Error();
  let timer: number | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      timer = window.setTimeout(() => reject(new Error()), 120_000);
      initAutoScript(autoScript, true);
      autoScript.selectCertificate("", resolve, () => reject(new Error()));
    });
  } finally {
    window.clearTimeout(timer);
  }
}
