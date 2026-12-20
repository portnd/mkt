# 0072. Deleting a member's account, apart from removing them, and resetting their password

- **Status:** Accepted
- **Date:** 2026-12-20
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0048](0048-tenant-member-and-budget-provisioning.md),
  [0061](0061-a-password-alone-signs-in.md),
  [0071](0071-a-person-chooses-a-username-when-they-accept-an-invitation.md)

## Context

"Remove" on the members page takes a person out of one workspace and nothing else. Their sign-in
account, and the row that stands for them in our database, stay (one account can belong to several
workspaces). So an admin who removed someone and invited the same address again found the old
account waiting: no new password, the old one to remember, and no way to give them a fresh start.
There was also no way for an admin to give a member who forgot their password a new one (a person
cannot reset it by email: the realm has no email sending, ADR 0061).

The founder asked for two things: a way to delete a member that is separate from removing them from
the workspace, and a way for an admin to reset a user's password.

## Decision

1. **Three separate buttons on a member's row** (the viewer's own row has none, and only for roles the
   viewer manages, as for changing a role): "ตั้งรหัสผ่านใหม่", "นำออก" (unchanged: the account stays,
   they can be invited back) and "ลบบัญชี" (red, with a plain warning). A line above the list says what
   each does.
2. **Reset password.** The sign-in account gets a new one-time password, shown once to the admin
   (never stored or logged; the audit event `member.password_reset` holds the role and person id
   only). The person must choose their own at the next sign-in, their old password stops working and
   all their sessions end at once. Same limits as changing a role: not your own account, only roles
   you may manage (an agency owner or operator: every role; a client admin: client roles).
3. **Delete account** (`member.account_deleted`):
   - The account is deleted at the identity provider, then, in one transaction, the person's row is
     **anonymised** and their membership removed. The row cannot be deleted: 29 tables point at it
     (audit, content, invitations, ...), all `ON DELETE RESTRICT`. The tombstone has a placeholder
     email (`deleted-<id>@deleted.invalid`), sign-in link (`deleted:<id>`) and name ("ผู้ใช้ที่ถูกลบ"),
     status `deleted` (migration 0077; a CHECK allows nothing else for a deleted row, and the
     provisioner role may update a row only to `deleted`, only for a member of the workspace it acts
     for). History keeps its actors by id; the address is free, so an invitation to it makes a new
     account with a new one-time password.
   - **Only when the person belongs to no other workspace**, for everyone including the agency
     owner and operators: otherwise `409 member_in_other_workspaces`, with no count and no names (a
     client admin must not learn where else someone works). Whoever manages the other workspaces
     removes them there first. This keeps one workspace's admin from locking someone out of another
     client's work. The agency's own staff, who sit in many workspaces, are therefore removed
     everywhere before their account can go: deliberate friction for the most powerful accounts.
   - The same limits as a reset: not your own account, only roles you manage.
   - Repeatable: an account already gone at the identity provider is not an error, so a failure
     between the two steps is finished by pressing the button again. The database step is one
     transaction, so a failed audit leaves the person as they were.
4. **How the number of workspaces is read.** A person's memberships in other workspaces cannot be
   seen under the tenant policy. A broad read policy on `core.memberships` would have widened every
   query that relies on the tenant policy alone (it did, in a first try: member lists and invitation
   checks saw other tenants, which the end-to-end tests caught). Instead the provisioner reads
   them for one named person only, through a setting that holds that person's id for the one query
   (`app.probe_user_id`, the pattern of the invitation lookup).
5. **The identity provider's service account needs nothing new:** reset-password, logout and delete are
   covered by its existing user-management role; its test that it may not touch clients or the realm
   still passes.

## Alternatives considered

### Delete the account when a member is removed

Removing someone from one client would delete their login for the others. Rejected: removal and
deletion are different decisions, which is what the founder asked to separate.

### Disable the account instead of deleting it

Keeps the address occupied: the admin's problem (a fresh start for the same address) stays.

### Hard-delete the row

Not possible without deleting or rewriting history in 29 tables, including the audit chain.

### Reset by email link

The realm sends no email (ADR 0061). An admin hands over a one-time password, as for a new invitee.

## Consequences

- Admins can unlock a member who forgot their password and can give someone a clean new start.
- A deleted person cannot be restored, only invited again as a new account.
- Deleting someone who sits in several workspaces takes one removal per other workspace first.
- Passwords are never in a log, an audit event or a URL; the console shows a reset password once and
  does not keep it.

## How it is enforced

`modules/tenancy` (`resetMemberPassword`, `deleteMemberAccount`, the Keycloak adapter), migrations
0077/0078, `apps/api` (`POST …/members/:id/password-reset`, `DELETE …/members/:id/account`), the members
page in `apps/console`. Tests: service, adapter, real Keycloak contract, PostgreSQL (tombstone-only
updates, one-person probe, the whole journey end to end), routes and the console.
