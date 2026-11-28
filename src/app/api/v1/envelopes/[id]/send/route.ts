import { MAX_JSON_BODY_BYTES, readBodyWithin } from "@/lib/api/body";
import { apiError, bodyTooLarge } from "@/lib/api/http";
import {
  apiDraftSendOptionsSchema,
  getApiEnvelope,
  sendEnvelopeForApi,
} from "@/lib/api/envelopes";
import {
  mixedIdentityKey,
  mixedIdentityRequestDigest,
} from "@/lib/mixed-identity";
import { API_SEND_LIMIT, handleApi, runIdempotently } from "@/lib/api/route";

type Context = { params: Promise<{ id: string }> };

// Sends a draft to its first signer.
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;

  return handleApi(
    request,
    "write",
    "api_envelope_send_failure",
    async (api) => {
      const raw = await readBodyWithin(request, MAX_JSON_BODY_BYTES);

      if (!raw) {
        return bodyTooLarge();
      }

      const text = new TextDecoder().decode(raw);
      let body: unknown;

      try {
        body = text.trim() ? (JSON.parse(text) as unknown) : {};
      } catch {
        return apiError(400, "invalid_request", "The body is not valid JSON.");
      }

      const options = apiDraftSendOptionsSchema.safeParse(body);

      if (!options.success) {
        return apiError(
          400,
          "invalid_request",
          // Do not reflect unknown keys or attacker-controlled values on this route.
          "Invalid send options. For verified-recipient mode use a verified DNI/NIE, without a certificate fingerprint.",
        );
      }

      const readBack = async () => {
        const envelope = await getApiEnvelope(api.actor.userId, id);

        return envelope
          ? { body: envelope, status: 200 }
          : {
              body: {
                error: { code: "not_found", message: "Envelope not found." },
              },
              status: 404,
            };
      };

      const mixed = options.data.mixedSigning !== undefined;
      const route = `POST /api/v1/envelopes/${id}/send`;
      let digest: string | undefined;
      if (options.data.mixedSigning?.customerIdentity) {
        const key = mixedIdentityKey();
        if (!key)
          return apiError(
            503,
            "internal_error",
            "Verified-recipient signing is not configured.",
          );
        digest = mixedIdentityRequestDigest(key, route, text);
      }
      return runIdempotently(
        api,
        route,
        text,
        async (remember) => {
          await sendEnvelopeForApi(api.actor, id, options.data);
          await remember(id);
          return readBack();
        },
        readBack,
        [API_SEND_LIMIT],
        digest,
      ).catch((error: unknown) => {
        // On this path, a raw database/transport error may contain protected
        // policy data. Known API errors already become responses inside the runner.
        if (mixed)
          throw new Error("Unexpected failure sending a mixed signing draft.");
        throw error;
      });
    },
  );
}
