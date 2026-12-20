# 0071. A person chooses a username when they accept an invitation

- **Status:** Accepted
- **Date:** 2026-12-20
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0048](0048-tenant-member-and-budget-provisioning.md),
  [0059](0059-our-own-sign-in-pages.md), [0061](0061-a-password-alone-signs-in.md)

## Context

Every account's username was its email address, set by the system when the invitation was accepted.
The invite page asked only for "ชื่อที่จะแสดง", which people read as a username, while the sign-in
page said "email or username" and offered no way to set one. The founder found both confusing and
too long to type: "ขอให้ตั้ง user ได้ พิมพ์ email มันยาวไป".

## Decision

1. **The invite page asks for a username.** Someone with a new account chooses what they sign in by:
   3–32 lower-case letters, digits and `.` `_` `-` inside (capitals are folded), starting and ending
   with a letter or digit. An `@` is never allowed, so a username can never read as another person's
   email, which also signs in. The check is a character scan (`parseUsername`), repeated in the
   console (`isUsername`) so the form can say what is wrong; the API decides.
2. **Both sign in.** Keycloak already accepts the username or the email (`loginWithEmailAllowed`).
   The sign-in page now says so everywhere: "ชื่อผู้ใช้หรืออีเมล", and the same in its errors.
3. **Taken names are refused up front.** The identity provider is asked for the username before the
   account is made (`GET users?username=…&exact=true`); a name another account has answers 409
   `username_taken`, shown on the username field so the person can pick another. The invitation stays
   open. A 409 from the create itself (a race) is read the same way.
4. **The display name is the person's name** ("ชื่อของคุณ"), shown to the team in the member list;
   the page now says so. Nothing signs in by it.
5. **Existing accounts are untouched.** Their username stays their email, which still signs in. An
   account that already exists (a person with a membership elsewhere, or an unused account made for
   this invitation) keeps the username it has; the one typed is not applied, and the page shows the
   one that works. An invitation accepted by an older console (no username sent) falls back to the
   email, so the API change is backwards compatible.

## Consequences

- Usernames are unique across the realm, first come first served. Changing one later is not built;
  an admin can do it in Keycloak.
- The temporary password and first-sign-in flow are unchanged.
- A username is public inside a workspace only through the display name the person types; the
  username itself is never listed in the console.

## How it is enforced

`modules/tenancy/src/domain/values.ts` (`parseUsername`), `keycloak-admin.ts` (`findByUsername`,
`username_taken`), `POST /v1/invitations/accept` (`username`), the invite form and its handler in
`apps/console`, and the sign-in wording in `infra/keycloak/themes/agency-os/login/messages/`. Tests
cover each layer, including the real Keycloak contract test.

## Amendment, 20 Dec 2026: the first sign-in is shorter (this amendment)

Found on the same day, in the same flow, so it ships with this change. Both are small and need no
decision of their own beyond this note.

1. **No "Update Account Information" page.** Keycloak's stock user profile requires a family name.
   An invitee who typed a one-word name (the account is made with the first word as given name and
   no family name) was sent to that page at first sign-in, after setting a new password. The setup
   script now removes `required` from the `lastName` attribute only; the given name stays required
   and every account is made with one. It runs on the next stage 0 deploy. Checked on the local
   Keycloak: a one-word-name account goes from the new password straight in.
2. **Thirty minutes, not ten, to finish a login.** The console keeps the login state in a cookie that
   lived ten minutes, a limit from when an authenticator app had to be set up. A first sign-in
   (one-time password, own password, the extra profile page) could run past it and end on "login
   timed out or opened twice". It now matches Keycloak's own login timeout, thirty minutes
   (`LOGIN_STATE_TTL_SECONDS`).
3. **The page that shows the one-time password says "at least 8 characters"** again; it still said
   15 after the realm minimum went back to 8 (ADR 0070).
