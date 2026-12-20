# 0070. The password minimum is 8 characters again

- **Status:** Accepted
- **Date:** 2026-12-20
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0061](0061-a-password-alone-signs-in.md) (amends decision 3),
  [0013](0013-managed-oidc-idp-workos.md)

## Context

The realm's minimum password length was 8 characters when every account also needed a one-time
code (the founder's choice, acceptable under NIST SP 800-63B only because of the second factor). When
ADR 0061 (19 Dec 2026) let a password alone sign in, it raised the minimum to 15, as the setup script
had said to do if the code was ever dropped. The founder did not expect the change: setting a
password on 20 Dec 2026 failed with "minimum length 15" and they asked why it was not 8.

## Decision

1. **The realm's minimum is 8 characters again** (`length(8)`, with maximum 128, not the user name or
   email, history 3). The founder decided this on 20 Dec 2026 after being told what it gives up.
2. Everything else in ADR 0061 stands: a password alone signs in, no one-time code.

## What it gives up

NIST SP 800-63B asks for at least 15 characters when a password is the only factor. With 8, a
password that is guessed or that leaked from another site is enough to sign in, and a team account
reaches every client's workspace. What stands in the way: brute-force lockout (5 failures, waits up
to 15 minutes), short tokens and sessions, no self sign-up, no password reset by email, one-time
invite links and deny-by-default authorisation. Passwords already set keep working in both
directions. Raising the minimum again is the same one-line change.

## How it is enforced

`infra/internal/keycloak-setup.sh` sets the realm policy on every deploy (stage 0 only: this goes
live when the founder orders a deploy); `infra/dev/keycloak/agency-os-realm.json` matches it for the
local stack. Temporary passwords are 20 characters, inside either rule.
