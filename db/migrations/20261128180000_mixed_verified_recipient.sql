-- No backfill. Old writers may still write v2/v3, but not v4.
CREATE OR REPLACE FUNCTION public.require_mixed_writer(policy_version text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF (policy_version IN ('2', '3', '4')) IS NOT TRUE OR
     current_setting('signudoc.mixed_signing_writer', true) IS DISTINCT FROM policy_version THEN
    RAISE EXCEPTION 'Incompatible mixed signing writer' USING ERRCODE = '55000';
  END IF;
END;
$$;

ALTER TABLE public.envelopes ADD CONSTRAINT mixed_verified_recipient_binding CHECK (
  CASE WHEN mixed_signing_policy->>'version' = '4' THEN (
    jsonb_typeof(mixed_signing_policy->'customerIdentityCommitment') = 'string'
    AND (mixed_signing_policy->>'customerIdentityCommitment') ~ '^[a-f0-9]{64}$'
    AND NOT (mixed_signing_policy ? 'customerCertificateSha256')
    AND NOT (mixed_signing_policy ? 'customerIdentity')
  ) IS TRUE ELSE NOT (coalesce(mixed_signing_policy, '{}'::jsonb) ? 'customerIdentityCommitment') END
);

CREATE OR REPLACE FUNCTION public.guard_mixed_signer_writer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE policy_version text;
BEGIN
  SELECT mixed_signing_policy->>'version' INTO policy_version
    FROM public.envelopes WHERE id = OLD.envelope_id;
  IF NEW.mixed_certificate_selected IS DISTINCT FROM OLD.mixed_certificate_selected THEN
    IF (policy_version IN ('3', '4')) IS NOT TRUE OR NOT NEW.mixed_certificate_selected OR OLD.status <> 'notified' THEN
      RAISE EXCEPTION 'Invalid mixed certificate selection' USING ERRCODE = '55000';
    END IF;
    PERFORM public.require_mixed_writer(policy_version);
  END IF;
  IF policy_version IS NULL THEN RETURN NEW; END IF;
  IF ROW(NEW.name, NEW.email, NEW.role, NEW.sign_order, NEW.signing_step, NEW.envelope_id)
      IS DISTINCT FROM ROW(OLD.name, OLD.email, OLD.role, OLD.sign_order, OLD.signing_step, OLD.envelope_id) THEN
    RAISE EXCEPTION 'Mixed signer identity is immutable' USING ERRCODE = '55000';
  END IF;
  IF NEW.status = 'signed' AND OLD.status IS DISTINCT FROM NEW.status THEN
    PERFORM public.require_mixed_writer(policy_version);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_mixed_provider_session_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE policy_version text;
BEGIN
  SELECT mixed_signing_policy->>'version' INTO policy_version
    FROM public.envelopes WHERE id = NEW.envelope_id;
  IF policy_version IS NOT NULL THEN
    PERFORM public.require_mixed_writer(policy_version);
  END IF;
  IF policy_version IN ('3', '4') AND NOT EXISTS (
    SELECT 1 FROM public.signers WHERE id = NEW.signer_id AND envelope_id = NEW.envelope_id
      AND status = 'notified' AND mixed_certificate_selected
  ) THEN
    RAISE EXCEPTION 'Certificate must be explicitly selected' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
