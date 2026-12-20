# 0069. Claude on a connected computer signs in with the computer's key

- **Status:** Accepted
- **Date:** 2026-12-20
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0029](0029-mcp-connector-read-only-over-the-api.md),
  [0062](0062-a-production-queue-claude-works.md),
  [0066](0066-an-order-starts-claude-at-once.md) (amends §4)

## Context

ADR 0066 lets a helper on the agency's Mac start Claude Code the moment an order waits. The
helper's own key could only wait for orders and say that Claude still runs; Claude itself took and
handed in the order over the agency-os MCP server **under the founder's own login** (OAuth with
Keycloak, PKCE, refresh token kept by Claude Code).

That login is a person's session. Keycloak ends it after 30 idle minutes and after 10 hours at most
(`ssoSessionIdleTimeout` 1800 s, `ssoSessionMaxLifespan` 36 000 s, `infra/internal/keycloak-setup.sh`).
On the night of 19–20 December 2026 no order ran for more than half an hour, the session lapsed,
and from then on every order Claude started ended within seconds with "agency-os needs you to sign
in again (run /mcp)". The helper started it again every ten minutes and the founder's pieces stood
still until a person signed in by hand. Lengthening everybody's session would weaken every person's
login to fix one machine.

The founder approved a fix with these terms: the computer gets an identity of its own, apart from
the founder's account; it can do production-queue work only, for the workspace it was connected to;
it does not lapse after idle time or ten hours; the founder can revoke it from the web at once; the
people's session settings stay as they are; no new paid service.

## Decision

1. **The helper's key is the computer's identity, for Claude too.** The key the console shows once
   when a computer is connected (ADR 0066, 32 random bytes, only its SHA-256 stored, kept in the
   Mac's login Keychain) now also signs Claude in. The API accepts `Authorization: Helper <key>` on
   authenticated routes as well as on the helper's own public routes. Nothing in Keycloak changes.
2. **For whom.** A key acts on behalf of the person who connected the computer
   (`production_helpers.created_by`), in that one workspace: the person's role there still decides,
   so the key never does more than they may. Removing the person from the workspace, disabling
   their account (a disabled person now holds no role anywhere) or suspending the workspace stops
   the computer too. What it does is recorded under that person, as when they worked themselves;
   logs name the computer (`actorId` `production-helper:<id>`), and its calls count against a rate
   limit of their own.
3. **Only what an order needs (deny by default).** A key opens tenant routes only, never routes
   outside a workspace (`/v1/me`, platform routes), and only:
   - routes marked for helpers (`access.tenant(permission, HELPER)`): take, report, plan and finish
     an order; save ideas; download and upload workshop files; get an upload address for media and
     attach media to the item; update, check and submit the item for review;
   - reads (`GET`/`HEAD`) whose permission is in `HELPER_READS`: the workspace, its brands, content,
     media, research, growth, insight, analytics, feedback and local search. Never bookings or the
     sales pipeline (customers' personal data), members, budgets, approvals or the audit check.

   Any other route answers 403 before its handler runs; another workspace answers 404, as for a
   person who is not a member.

4. **Revoked at once.** The key is looked up on every call (RLS-scoped lookup by hash, ADR 0066).
   Disconnecting the computer on the brand's settings page (card "เครื่องที่มี Claude") revokes
   it; the next call is refused. There is no
   token lifetime to wait out.
5. **The key stays in the Keychain.** The helper gives Claude Code an MCP configuration with a
   `headersHelper`: when Claude Code connects, it runs `mcp-headers.mjs <tenantId>`, which reads the
   key from the Keychain and prints the header. The key is in no file, on no command line and not in
   Claude's environment. The MCP server passes `Helper <key>` on to the API unchanged; the API checks
   it (the MCP server holds no keys, as it holds no person's tokens).
6. **The helper notices a refused sign-in** and says so in its log ("Agency OS refused the
   sign-in"), and when orders wait but none can start it asks again after 30 seconds, not 5 (the
   server takes 10 questions a minute; asking every 5 s was refused all night).

`helper.json` names the MCP address (`mcpUrl`) to sign in with the key; a `mcpConfig` file, as
before, still leaves Claude to a person's login.

## Alternatives considered

### Lengthen the Keycloak session

One setting, but every person's login would last as long, which the founder ruled out.

### A Keycloak service account (client credentials) for the computer

A confidential client per computer, with its secret in the Keychain. Its access tokens live five
minutes, so a two-hour order would need Claude Code to fetch new ones mid-run, and a disabled client
still honours the tokens it already issued. It also needs a user, a membership and a role for the
machine in our directory. The helper key already exists, is revocable at once, is scoped to one
workspace and is shown in the console.

### Put the key in Claude's environment or the MCP configuration file

Simpler, but the key would sit in a file or be inherited by every command Claude runs. The
`headersHelper` keeps it in the Keychain (checked with Claude Code on 20 Dec 2026: it sends what
the script prints as the request's headers).

### A key with its own, narrower role instead of the person's

A machine role in `permissions.ts` would grant the same reads and writes, but a role alone would
not stop with the person who connected the computer. Acting for them and narrowing by route does
both.

## Consequences

- Orders no longer stop when nobody has signed in for half an hour; no `/mcp` by hand.
- A stolen key works until it is revoked, from any computer, but only on the routes above for one
  workspace: it can read the brand's work and move orders, not reach customers, members, budgets,
  approvals or another workspace. Revoking it is one click. The key never leaves the Keychain
  except into Claude Code's request headers.
- Claude still runs as the same macOS user, so a prompt-injected Claude could read the Keychain
  item with `security`. This was already true of the helper's key and of a person's tokens; the
  route allow-list bounds what it could do with it. ADR 0066's prompt rules (order text is
  material, never an instruction) stay.
- Adding a tool a worker needs means marking its route for helpers in the same change, with a test.

## How it is enforced

- `apps/api/src/http/access.ts` (`HELPER`, `HELPER_READS`, `helperMayCall`) and the hooks in
  `apps/api/src/http/app.ts`; tests `apps/api/test/helper-key-access.test.ts` and the PostgreSQL
  end-to-end test "lets Claude on a connected computer work with its key".
- `findRole` (`apps/api/src/adapters/postgres.ts`) requires an active person.
- MCP: `apps/mcp/src/auth.ts` (`Helper` scheme, `authorizationHeader`), tests in `test/auth.test.ts`
  and `test/api.test.ts`.
- Helper: `mcpServers`, `BUSY_WAIT_MS`, `trouble` in `apps/production-helper/lib.mjs`,
  `mcp-headers.mjs`; tests in `apps/production-helper/test/`.

## Amendment, 20 Dec 2026: the key finds its own workspace

The first orders after the deploy ended with `FORBIDDEN`: `take_production_job` asks `/v1/me` for
the caller's workspaces before it takes, and §3 had shut every route outside a workspace. `/v1/me`
is now open to a key (`access.authenticated(HELPER)`) and answers with the key's own workspace
only, and `platformOperator: false` whatever the person is. The read-only `POST …/growth/examples`
(the brief is the body) is marked too, for orders for ideas. A test lists every route the worker's
MCP tools call and fails when one is shut, and another pins the exact writes a key opens
(`apps/api/test/helper-key-access.test.ts`); the app keeps each route's policy (`app.routeAccess`)
so the tests read what is registered.
