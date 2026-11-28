"use client";

import { useSyncExternalStore } from "react";

import { isAutoFirmaDesktop } from "@/lib/autofirma";

function subscribe() {
  return () => {};
}

export function canUseAutoFirmaHere() {
  const mobile = (
    navigator as Navigator & { userAgentData?: { mobile: boolean } }
  ).userAgentData?.mobile;
  return (
    typeof window.WebSocket === "function" &&
    isAutoFirmaDesktop(navigator.userAgent, mobile)
  );
}

export function useAutoFirmaDesktop() {
  return useSyncExternalStore(subscribe, canUseAutoFirmaHere, () => null);
}
