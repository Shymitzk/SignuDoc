"use client";

import Script from "next/script";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  AUTOFIRMA_PORTS,
  AUTOFIRMA_SCRIPT_PATH,
  parseAutoFirmaChallenge,
} from "@/lib/autofirma";

import { t } from "@/lib/i18n";

import {
  canUseAutoFirmaHere,
  useAutoFirmaDesktop,
} from "./use-autofirma-desktop";

type AutoScript = {
  cargarAppAfirma(): void;
  setPortRange(min: number, max: number): void;
  sign(
    digest: string,
    algorithm: string,
    format: string,
    parameters: string,
    success: (cms: string) => void,
    failure: () => void,
  ): void;
};

export function AutoFirmaPilot({ locale }: { locale: "en" | "es" }) {
  const messageFor = (es: string, en: string) => (locale === "es" ? es : en);
  const retry = messageFor(
    "No se pudo completar la firma. Vuelve a abrir el enlace del correo para reintentarlo.",
    "The signature could not be completed. Open the email link again to retry.",
  );
  const compatibleDesktop = useAutoFirmaDesktop();
  const [scriptReady, setScriptReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function complete(state: string, cms: string) {
    try {
      const response = await fetch("/api/signing/provider/autofirma", {
        body: JSON.stringify({ state, cms }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const result = (await response.json()) as {
        problem?: string;
        redirectPath?: string;
      };

      if (response.ok && result.redirectPath?.startsWith("/sign/")) {
        window.location.replace(result.redirectPath);
        return;
      }

      setMessage(
        result.problem === "name"
          ? messageFor(
              "El nombre del certificado no coincide con el del firmante de la solicitud.",
              "The name on the certificate does not match the invited signer.",
            )
          : retry,
      );
    } catch {
      setMessage(retry);
    }

    setBusy(false);
  }

  function sign() {
    const challenge = parseAutoFirmaChallenge(window.location.hash);
    const autoScript = (window as Window & { AutoScript?: AutoScript })
      .AutoScript;

    if (!challenge || !autoScript) {
      setMessage(retry);
      return;
    }

    if (!canUseAutoFirmaHere()) {
      setMessage(t(locale, "autofirma.compatibleDevice"));
      return;
    }

    setBusy(true);
    setMessage(null);

    try {
      autoScript.setPortRange(AUTOFIRMA_PORTS[0], AUTOFIRMA_PORTS[4]);
      autoScript.cargarAppAfirma();
      autoScript.sign(
        challenge.digest,
        "SHA256withRSA",
        "CAdES",
        "mode=explicit\nprecalculatedHashAlgorithm=SHA-256",
        (cms) => void complete(challenge.state, cms),
        () => {
          setMessage(
            messageFor(
              "La firma se canceló o AutoFirma no pudo abrirse. Comprueba que esté instalada e inténtalo de nuevo.",
              "Signing was canceled or AutoFirma could not open. Make sure it is installed and retry.",
            ),
          );
          setBusy(false);
        },
      );
    } catch {
      setMessage(retry);
      setBusy(false);
    }
  }

  return (
    <main
      lang={locale}
      className="mx-auto grid min-h-dvh max-w-xl content-center gap-5 px-6 py-12"
    >
      {compatibleDesktop === true ? (
        <Script
          src={AUTOFIRMA_SCRIPT_PATH}
          strategy="afterInteractive"
          onReady={() => setScriptReady(true)}
          onError={() =>
            setMessage(
              messageFor(
                "El componente de AutoFirma no está disponible en esta instalación.",
                "The AutoFirma component is not available on this installation.",
              ),
            )
          }
        />
      ) : null}
      <h1 className="text-2xl font-bold">
        {messageFor("Firma con AutoFirma", "Sign with AutoFirma")}
      </h1>
      {compatibleDesktop === false ? (
        <p>{t(locale, "autofirma.compatibleDevice")}</p>
      ) : null}
      <p>
        {messageFor(
          "Abre AutoFirma en este ordenador, selecciona tu certificado y confirma la firma. Tu clave privada permanece en el dispositivo.",
          "Open AutoFirma on this computer, select your certificate and confirm the signature. Your private key stays on your device.",
        )}
      </p>
      <div>
        <Button
          disabled={compatibleDesktop !== true || !scriptReady || busy}
          onClick={sign}
          type="button"
        >
          {busy
            ? messageFor("Esperando la firma…", "Waiting for signature…")
            : messageFor("Abrir AutoFirma", "Open AutoFirma")}
        </Button>
      </div>
      {message ? <p role="alert">{message}</p> : null}
    </main>
  );
}
