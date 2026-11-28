"use client";

import Script from "next/script";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  AUTOFIRMA_PORTS,
  AUTOFIRMA_SCRIPT_PATH,
  parseAutoFirmaChallenge,
} from "@/lib/autofirma";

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

const retry =
  "No se pudo completar la firma. Vuelve a abrir el enlace del correo para reintentarlo.";

export function AutoFirmaPilot() {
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
          ? "El nombre del certificado no coincide con el del firmante de la solicitud."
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

    if (!navigator.userAgent.includes("Windows") || !window.WebSocket) {
      setMessage(
        "Para esta prueba, abre el enlace en Chrome o Edge en Windows.",
      );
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
            "La firma se canceló o AutoFirma no pudo abrirse. Comprueba que esté instalada e inténtalo de nuevo.",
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
      lang="es"
      className="mx-auto grid min-h-dvh max-w-xl content-center gap-5 px-6 py-12"
    >
      <Script
        src={AUTOFIRMA_SCRIPT_PATH}
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
        onError={() =>
          setMessage(
            "El componente de AutoFirma no está disponible en esta instalación.",
          )
        }
      />
      <h1 className="text-2xl font-bold">Firma con AutoFirma</h1>
      <p>
        Abre AutoFirma en este ordenador, selecciona tu certificado y confirma
        la firma. Tu clave privada permanece en el dispositivo.
      </p>
      <div>
        <Button disabled={!scriptReady || busy} onClick={sign} type="button">
          {busy ? "Esperando la firma…" : "Abrir AutoFirma"}
        </Button>
      </div>
      {message ? <p role="alert">{message}</p> : null}
    </main>
  );
}
