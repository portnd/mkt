-- Deleting a person's account (ADR 0072). The row can never be removed: audit events, content,
-- invitations and 29 other tables point at it, all ON DELETE RESTRICT. So deleting is anonymising:
-- the account is deleted at the identity provider, and the row stays as a tombstone with no email,
-- name or sign-in link, so the history keeps its actors and the address is free for a new account.
-- The CHECKs are added NOT VALID, so no row is scanned under the lock; 0078 validates them.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- The list of statuses only grows: the new CHECK is added in the same transaction, so no row is
-- ever without one.
-- squawk-ignore ban-drop-constraint
ALTER TABLE core.users DROP CONSTRAINT users_status_valid;

ALTER TABLE core.users
  ADD CONSTRAINT users_status_valid CHECK (status IN ('active', 'disabled', 'deleted')) NOT VALID;

-- A tombstone looks like one and nothing else: a placeholder address and sign-in link built from
-- the row's own id (so both stay unique), and the same placeholder name.
ALTER TABLE core.users
  ADD CONSTRAINT users_deleted_tombstone CHECK (
    status <> 'deleted'
    OR (
      email = 'deleted-' || id::text || '@deleted.invalid'
      AND idp_subject = 'deleted:' || id::text
      AND display_name = 'ผู้ใช้ที่ถูกลบ'
    )
  ) NOT VALID;

COMMENT ON COLUMN core.users.status IS
  'active, disabled (cannot sign in, kept as is) or deleted (anonymised tombstone: placeholder email, IdP link and name; the account no longer exists at the identity provider).';

-- The provisioner anonymises an account in the workspace the unit of work acts for, and only into
-- a tombstone: the check below is what a row may become, never anything else.
GRANT UPDATE (idp_subject, email, display_name, status) ON core.users TO agency_provisioner;
CREATE POLICY users_provisioner_delete_account ON core.users
  FOR UPDATE TO agency_provisioner
  USING (
    EXISTS (
      SELECT 1 FROM core.memberships AS m
      WHERE m.user_id = core.users.id AND m.tenant_id = core.current_tenant_id()
    )
  )
  WITH CHECK (status = 'deleted');

-- Whether a person belongs to other workspaces is asked before their account is deleted, across
-- tenants. Only for the one person named in the transaction, as the invitation lookup does it
-- (app.invitation_token_sha256): a broad read policy would widen every memberships query that
-- relies on the tenant policy alone. Unset or malformed resolves to NULL, so it fails closed.
CREATE FUNCTION core.current_probe_user_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$
    SELECT CASE
      WHEN pg_catalog.current_setting('app.probe_user_id', true)
        ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN pg_catalog.current_setting('app.probe_user_id', true)::uuid
    END
  $$;
REVOKE ALL ON FUNCTION core.current_probe_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.current_probe_user_id() TO agency_provisioner;

CREATE POLICY memberships_provisioner_probe ON core.memberships
  FOR SELECT TO agency_provisioner
  USING (user_id = core.current_probe_user_id());
