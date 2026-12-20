# 0061. A password alone signs in: no one-time code on stage 0

- **Status:** Accepted
- **Date:** 2026-12-19
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0013](0013-managed-oidc-idp-workos.md) (amends decision 2, MFA),
  [0026](0026-stage-1-platform-on-digitalocean-with-self-hosted-keycloak.md),
  [0029](0029-mcp-connector-read-only-over-the-api.md), [0048](0048-tenant-member-and-budget-provisioning.md),
  [0059](0059-our-own-sign-in-pages.md)

## Context

Stage 0 asked every account, team and client alike, to set up an authenticator app at first
sign-in and to type its six-digit code on every sign-in (ADR 0013 decision 2, carried into the
Keycloak realm by `infra/internal/keycloak-setup.sh` and into new accounts by ADR 0048).

The founder decided that signing in should take a password only, for every account: shop owners
approving posts on a phone found the code a barrier, and the founder accepts the risk for the team's
accounts too. The founder was told before deciding what this gives up: anyone who learns a password
(a fake sign-in page, a password reused on a site that leaked) can sign in at once, and a team
account reaches every client's workspace.

## Decision

1. **No one-time code.** The realm's `CONFIGURE_TOTP` required action is disabled and not a default
   action, so no account is asked to set one up, including accounts made before that still wait for
   it. The browser flow's conditional second-factor step is disabled, so accounts that set a code up
   before are not asked for it. Their stored code stays, unused.
2. **New accounts** are created with `UPDATE_PASSWORD` as their only first-sign-in action.
3. **Longer passwords** (amended by ADR [0070](0070-the-password-minimum-is-8-again.md): the minimum is
   8 again). With a single factor the realm's minimum length goes from 8 to 15
   characters (NIST SP 800-63B), with the rest of the policy unchanged (maximum 128, not the user
   name or email, history 3). A password set before keeps working until it is next changed.
4. **What still protects an account:** brute-force lockout (5 failures, waits up to 15 minutes),
   short tokens and sessions, refresh-token rotation, no self sign-up and no password reset by
   email, one-time invite links and deny-by-default authorisation in Agency OS. The MCP connector
   (ADR 0029) signs in through the same realm, so it too takes a password alone.

## Consequences

- Signing in is one step on any device. A leaked password is now enough to sign in; a leaked team
  password exposes every client workspace that account can reach.
- ADR 0013's "MFA is mandatory for all staff" no longer holds on stage 0. Revisit before stage 1,
  before the first client asks for MFA in a contract or security review, or after any sign of a
  compromised account; turning it back on is the reverse of decision 1 and needs no code change
  beyond restoring `CONFIGURE_TOTP` in `FIRST_SIGN_IN_ACTIONS`.
- Passkeys (WebAuthn) remain the better long-term answer: phishing-resistant and no code to type.
  They are not part of this decision.

## Alternatives considered

- **Keep the code for team accounts, drop it for client accounts.** Recommended to the founder, as
  the team's accounts reach every client. Not chosen: the founder wants one simple sign-in for
  everyone.
- **Ask for the code less often (a trusted device).** Keycloak has no built-in "remember this
  device" for one-time codes; it needs an extension. Not chosen.
