import { NextResponse } from "next/server";
import { mixedSigningAccountForRequest } from "@/lib/auth/route-session";

import { MAX_JSON_BODY_BYTES, readBodyWithin } from "@/lib/api/body";
import {
  autoFirmaCertificateFingerprint,
  parseAutoFirmaCompletion,
} from "@/lib/autofirma";
import {
  ProviderSigningError,
  resumeProviderSigning,
} from "@/lib/provider-signing";
import {
  getClientIpAddress,
  getRequestUserAgent,
} from "@/lib/security/request";
import {
  applyPublicLinkRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";
import { readCookie, verifiedMethodsFromCookies } from "@/lib/signer-checks";
import { resolveAppUrl } from "@/lib/utils/env";

export const maxDuration = 60;

const headers = { "cache-control": "private, no-store" };

function fail(status: number, problem: "expired" | "failed" | "name") {
  return NextResponse.json({ problem }, { headers, status });
}

export async function POST(request: Request) {
  if (!autoFirmaCertificateFingerprint()) {
    return fail(404, "expired");
  }

  const appUrl = resolveAppUrl(process.env);

  if (!appUrl || request.headers.get("origin") !== new URL(appUrl).origin) {
    return fail(403, "failed");
  }

  const ipAddress = getClientIpAddress(request.headers);
  const rateLimitResponse = await applyPublicLinkRateLimit({
    category: "signing_submit",
    key: buildRateLimitKey([
      "signing-provider-autofirma",
      ipAddress ?? "unknown",
    ]),
    limit: 30,
    request,
    windowMs: 10 * 60 * 1000,
  });

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const raw = await readBodyWithin(request, MAX_JSON_BODY_BYTES);

  if (!raw) {
    return fail(413, "failed");
  }

  let body: unknown;

  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return fail(400, "failed");
  }

  const signed = parseAutoFirmaCompletion(body);

  if (!signed) {
    return fail(400, "failed");
  }

  const cookieHeader = request.headers.get("cookie");

  try {
    const next = await resumeProviderSigning(
      signed.state,
      new URLSearchParams(),
      {
        localCms: signed.cms,
        authenticatedAccountFor: () => mixedSigningAccountForRequest(request),
        requestMeta: {
          ipAddress,
          userAgent: getRequestUserAgent(request.headers),
        },
        verifiedMethodsFor: (token) =>
          verifiedMethodsFromCookies(token, (name) =>
            readCookie(cookieHeader, name),
          ),
      },
    );

    return "redirectPath" in next
      ? NextResponse.json(next, { headers })
      : fail(500, "failed");
  } catch (error) {
    if (error instanceof ProviderSigningError) {
      const problem = error.problem === "cancelled" ? "failed" : error.problem;
      return fail(problem === "expired" ? 409 : 422, problem);
    }

    return fail(500, "failed");
  }
}
