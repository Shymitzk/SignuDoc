-- Fail the migration instead of silently rebinding an in-flight v1 test envelope.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.envelopes WHERE status = 'sent'
      AND mixed_signing_policy IS NOT NULL
      AND mixed_signing_policy->>'version' IS DISTINCT FROM '2') THEN
    RAISE EXCEPTION 'Resolve active mixed signing envelopes before changing writer version';
  END IF;
END;
$$;

-- This is a compatibility guard, not an authentication boundary against a
-- principal with arbitrary SQL access. Application transactions advertise v2
-- only at the guarded call sites. Older binaries cannot create a v1 policy.
CREATE FUNCTION public.require_mixed_writer_v2() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('signudoc.mixed_signing_writer', true) IS DISTINCT FROM '2' THEN
    RAISE EXCEPTION 'Incompatible mixed signing writer' USING ERRCODE = '55000';
  END IF;
END;
$$;

CREATE FUNCTION public.guard_mixed_envelope_writer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.mixed_signing_policy IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR OLD.mixed_signing_policy IS NULL THEN
    PERFORM public.require_mixed_writer_v2();
    IF (NEW.mixed_signing_policy->>'version' = '2'
      AND NEW.mixed_signing_policy->>'senderUserId' = NEW.user_id
      AND length(NEW.mixed_signing_policy->>'providerAccountName') > 0
      AND length(NEW.mixed_signing_policy->>'providerAccountEmail') > 0) IS NOT TRUE THEN
      RAISE EXCEPTION 'Invalid mixed signing policy version or binding' USING ERRCODE = '55000';
    END IF;
  ELSIF (NEW.status = 'completed' AND OLD.status IS DISTINCT FROM NEW.status)
      OR NEW.revision_key IS DISTINCT FROM OLD.revision_key
      OR NEW.revision_sha256 IS DISTINCT FROM OLD.revision_sha256 THEN
    PERFORM public.require_mixed_writer_v2();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_mixed_envelope_writer BEFORE INSERT OR UPDATE OF
  mixed_signing_policy, status, revision_key, revision_sha256 ON public.envelopes
FOR EACH ROW EXECUTE FUNCTION public.guard_mixed_envelope_writer();

CREATE FUNCTION public.guard_mixed_signer_writer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.envelopes WHERE id = OLD.envelope_id
      AND mixed_signing_policy IS NOT NULL) THEN RETURN NEW; END IF;
  IF ROW(NEW.name, NEW.email, NEW.role, NEW.sign_order, NEW.signing_step, NEW.envelope_id)
      IS DISTINCT FROM ROW(OLD.name, OLD.email, OLD.role, OLD.sign_order, OLD.signing_step, OLD.envelope_id) THEN
    RAISE EXCEPTION 'Mixed signer identity is immutable' USING ERRCODE = '55000';
  END IF;
  IF NEW.status = 'signed' AND OLD.status IS DISTINCT FROM NEW.status THEN
    PERFORM public.require_mixed_writer_v2();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_mixed_signer_writer BEFORE UPDATE OF
  name, email, role, sign_order, signing_step, envelope_id, status ON public.signers
FOR EACH ROW EXECUTE FUNCTION public.guard_mixed_signer_writer();

CREATE FUNCTION public.guard_mixed_provider_session_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.envelopes WHERE id = NEW.envelope_id
      AND mixed_signing_policy IS NOT NULL) THEN
    PERFORM public.require_mixed_writer_v2();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_mixed_provider_session_insert BEFORE INSERT ON public.provider_signing_sessions
FOR EACH ROW EXECUTE FUNCTION public.guard_mixed_provider_session_insert();
