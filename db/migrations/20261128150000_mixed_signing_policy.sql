-- Existing envelopes remain on their original signature policy.
ALTER TABLE envelopes ADD COLUMN mixed_signing_policy jsonb;
ALTER TABLE envelopes ADD CONSTRAINT mixed_signing_policy_scope CHECK (
  mixed_signing_policy IS NULL OR (
    jsonb_typeof(mixed_signing_policy) = 'object'
    AND (signature_level = 'advanced' AND signature_provider = 'autofirma'
      AND delivery = 'email' AND NOT part11 AND status <> 'draft') IS TRUE
  )
);

CREATE FUNCTION freeze_envelope_mixed_signing_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'draft' AND NEW.mixed_signing_policy IS DISTINCT FROM OLD.mixed_signing_policy
     AND NOT (OLD.status = 'sent' AND NEW.status = 'draft' AND NEW.mixed_signing_policy IS NULL
              AND OLD.revision_key IS NULL) THEN
    RAISE EXCEPTION 'Sent envelope signing policy is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER freeze_mixed_signing_policy BEFORE UPDATE OF mixed_signing_policy ON envelopes
FOR EACH ROW EXECUTE FUNCTION freeze_envelope_mixed_signing_policy();
