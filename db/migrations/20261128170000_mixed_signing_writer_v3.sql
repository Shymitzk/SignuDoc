-- Keep issued v2 envelopes writable by their existing writer. A v2 binary
-- must never create or advance a v3 policy. No backfill of issued envelopes.
ALTER TABLE public.signers ADD COLUMN mixed_certificate_selected boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.require_mixed_writer(policy_version text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF (policy_version IN ('2', '3')) IS NOT TRUE OR
     current_setting('signudoc.mixed_signing_writer', true) IS DISTINCT FROM policy_version THEN
    RAISE EXCEPTION 'Incompatible mixed signing writer' USING ERRCODE = '55000';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_mixed_envelope_writer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.mixed_signing_policy IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR OLD.mixed_signing_policy IS NULL THEN
    PERFORM public.require_mixed_writer(NEW.mixed_signing_policy->>'version');
    IF (NEW.mixed_signing_policy->>'senderUserId' = NEW.user_id
      AND length(NEW.mixed_signing_policy->>'providerAccountName') > 0
      AND length(NEW.mixed_signing_policy->>'providerAccountEmail') > 0) IS NOT TRUE THEN
      RAISE EXCEPTION 'Invalid mixed signing policy version or binding' USING ERRCODE = '55000';
    END IF;
  ELSIF (NEW.status = 'completed' AND OLD.status IS DISTINCT FROM NEW.status)
      OR NEW.revision_key IS DISTINCT FROM OLD.revision_key
      OR NEW.revision_sha256 IS DISTINCT FROM OLD.revision_sha256 THEN
    PERFORM public.require_mixed_writer(NEW.mixed_signing_policy->>'version');
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_mixed_signer_writer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE policy_version text;
BEGIN
  SELECT mixed_signing_policy->>'version' INTO policy_version
    FROM public.envelopes WHERE id = OLD.envelope_id;
  IF NEW.mixed_certificate_selected IS DISTINCT FROM OLD.mixed_certificate_selected THEN
    IF policy_version IS DISTINCT FROM '3' OR NOT NEW.mixed_certificate_selected OR OLD.status <> 'notified' THEN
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

DROP TRIGGER guard_mixed_signer_writer ON public.signers;
CREATE TRIGGER guard_mixed_signer_writer BEFORE UPDATE OF
  name, email, role, sign_order, signing_step, envelope_id, status, mixed_certificate_selected ON public.signers
FOR EACH ROW EXECUTE FUNCTION public.guard_mixed_signer_writer();

CREATE OR REPLACE FUNCTION public.guard_mixed_provider_session_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE policy_version text;
BEGIN
  SELECT mixed_signing_policy->>'version' INTO policy_version
    FROM public.envelopes WHERE id = NEW.envelope_id;
  IF policy_version IS NOT NULL THEN
    PERFORM public.require_mixed_writer(policy_version);
  END IF;
  IF policy_version = '3' AND NOT EXISTS (
    SELECT 1 FROM public.signers WHERE id = NEW.signer_id AND envelope_id = NEW.envelope_id
      AND status = 'notified' AND mixed_certificate_selected
  ) THEN
    RAISE EXCEPTION 'Certificate must be explicitly selected' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
