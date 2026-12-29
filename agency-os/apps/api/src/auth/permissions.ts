/** Mirrors the CHECK constraint on core.memberships.role. */
export const ROLES = [
  'agency_owner',
  'strategist',
  'creative',
  'engineer',
  'performance',
  'ops',
  'client_admin',
  'client_approver',
  'client_viewer',
] as const;

export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'tenant.read',
  'audit.verify',
  'approval.read',
  'approval.decide',
  'brand.read',
  'brand.write',
  'brand.profile.approve',
  'brand.erase',
  'brand.promotion.write',
  'analytics.read',
  'analytics.manage',
  'booking.read',
  'booking.write',
  'booking.manage',
  'booking.customer.read',
  'pipeline.read',
  'pipeline.write',
  'pipeline.approve',
  'content.read',
  'content.draft.read',
  'content.write',
  'content.review',
  'content.approve',
  'content.publish.manage',
  'feedback.read',
  'feedback.write',
  'feedback.approve',
  'growth.read',
  'growth.write',
  'growth.inbox.manage',
  'insight.read',
  'insight.write',
  'media.read',
  'media.write',
  'media.approve',
  'media.kill',
  'web.launch.read',
  'web.launch.manage',
  'web.client_read.read',
  'web.client_read.write',
  'research.read',
  'research.write',
  'research.manage',
  'local_search.read',
  'local_search.write',
  'local_search.approve',
  'member.read',
  'member.manage',
  'budget.read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * Role → permission grants. Deny by default: a permission not listed here is
 * not granted, and every new permission must be added explicitly per role.
 */
/*
 * Brand Brain (ADR 0024):
 * - brand.read: everyone on the account reads brand knowledge and searches it.
 * - brand.write: people who author brand material (agency strategy and creative, the client admin).
 * - brand.profile.approve: the sign-off ACTION_PLAN §8.1 requires: the Creative Director side
 *   (agency_owner, creative) and the client side (client_admin, client_approver).
 * - brand.erase: PDPA erasure. The client is the data controller, so its admin can erase; the
 *   agency owner can act on a client's written instruction.
 *
 * Analytics (ADR 0028, 0034):
 * - analytics.read: everyone who reads the brand sees its data connections and their sync state,
 *   its reports (daily, SEO, weekly summary) and the anomalies found on its metrics.
 * - analytics.manage: connecting, pausing and resuming data sources and acknowledging anomalies:
 *   the people who run the account's marketing (agency_owner, strategist, performance) and the
 *   client's admin, whose accounts they are.
 *
 * Booking (ADR 0032):
 * - booking.read: the schedule, catalogue and free slots, without personal data (a booking shows a
 *   customer id only). Everyone who runs or follows the account; not creative, whose work does not
 *   need the client's appointments.
 * - booking.write: requesting, confirming, rescheduling, cancelling and closing bookings, and
 *   adding customers (write-only: their data is sealed and not shown back). The booking desk: ops
 *   on the agency side, the client admin on the client side, and the agency owner.
 * - booking.manage: services, prices, providers, areas, working hours, time off and the
 *   cancellation policy. The same people: they run the client's operations.
 * - booking.customer.read: opens customers' personal data (name, phone, LINE ID, home address),
 *   every read audited. Only those who must contact the customer or send a provider to the home
 *   (ACTION_PLAN §3.3, §8.4 "accessible only to those assigned"): ops, the client admin and the
 *   agency owner. Strategy, performance and engineering work from bookings without it.
 *
 * B2B pipeline (ADR 0036). Contacts are personal data, so access follows need, not seniority:
 * - pipeline.read: the people who run the brand's sales and its account (agency_owner,
 *   strategist, creative, ops) and the client, whose pipeline it is (client_admin,
 *   client_approver, client_viewer). Not engineer or performance: operating the platform and
 *   buying media need no prospect names, emails or phone numbers.
 * - pipeline.write: records accounts, contacts, deals, drafts and opt-outs and marks what was
 *   sent: the people who do the selling (agency_owner, strategist, ops) and client_admin. Not
 *   creative: copy is drafted in chat and reviewed, deals and opt-outs are sales records.
 * - pipeline.approve: signs off outreach and proposals before a person sends them (ACTION_PLAN
 *   §4.4, L2): agency_owner and strategist for the agency, client_admin and client_approver
 *   for the client, whose name and prices go out. Not ops or creative: proposals commit prices.
 *
 * Content (ADR 0037, autonomy L1: AI drafts, a person approves everything):
 * - content.read: everyone who reads the brand sees its content, calendar and results: the client
 *   roles only what the team has let through (client_review and later, ADR 0055).
 * - content.draft.read: unfinished work, the media library and the quality reviews: every agency
 *   role and no client role. Holding it is what makes a caller the team's side of a review.
 * - content.write: the agency's authors (agency_owner, strategist, creative): drafting, submitting
 *   for review, scheduling, marking published and recording results. Not client_admin: the agency
 *   makes the work and the client decides on it (ADR 0055).
 * - content.review: the team's look before the client's, passing an item on: the Creative Director
 *   side (agency_owner, creative).
 * - content.approve: the sign-off before anything goes out, by the same people who approve the
 *   Brand Profile (brand.profile.approve): the Creative Director side (agency_owner, creative)
 *   and the client side (client_admin, client_approver), each recorded as the side it is.
 *
 * - content.publish.manage: connects a brand's Facebook Page and Instagram account and turns
 *   auto-posting on or off (ADR 0053): whoever answers for what appears in the brand's name
 *   without another look. agency_owner for the agency, client_admin for the client.
 *
 * Promotions (ADR 0058): brand.read lists them. brand.promotion.write adds, edits and switches
 *   them on and off: everyone who writes brand knowledge (brand.write) and client_approver, because
 *   the shop owner who approves the work is the one who knows which offers still run. Not
 *   client_viewer. Nothing is ever deleted.
 *
 * Feedback Loop (ADR 0038). Questions are stored de-identified; an approved gap document becomes
 * knowledge Brand Brain answers customers from:
 * - feedback.read: everyone who reads the brand sees the weekly groups, topics and drafts.
 * - feedback.write: records unanswered questions, names and merges topics, drafts and submits gap
 *   documents: the people who author brand material (as brand.write) and ops, who answer
 *   customers on LINE and at the booking desk and so hear what the documents lack.
 * - feedback.approve: lets a drafted document into Brand Brain. A new permission rather than
 *   brand.write: brand.write is the authors' permission (strategist and client_admin draft with
 *   it), while this is a sign-off on facts and claims the agent will repeat to customers. It
 *   mirrors brand.profile.approve and content.approve: the Creative Director side (agency_owner,
 *   creative) and the client side (client_admin, client_approver), whose business it describes.
 *   client_approver signs off without being able to write, as for the Brand Profile.
 *
 * Media Engine L1 (ADR 0042, D7: recommend only; nothing writes to an ad platform). Budgets are the
 * client's money, so who may move a proposal forward is narrower than who may read it:
 * - media.read: everyone on the account sees the campaign performance view, the guardrails, the
 *   kill switch state and the proposals: aggregated ad numbers, no personal data (as
 *   analytics.read, which every role holds).
 * - media.write: drafts, edits, deletes and submits budget proposals: the people who plan the
 *   account's media (agency_owner, strategist, performance) and the client_admin. Not creative,
 *   engineer or ops: their work needs no budget proposals.
 * - media.approve: approves or rejects proposals, marks one applied after changing the budgets in
 *   Ads Manager, and sets the guardrails (caps, maximum change, allowed campaigns: loosening them
 *   is approving more spend). Money, so the narrowest set: agency_owner, performance (who runs
 *   the ad accounts) and client_admin (whose money it is). Not strategist: drafting and approving
 *   one's own plan would leave no second view; not client_approver: content sign-off is not budget
 *   authority.
 * - media.kill: stops or resumes the brand's kill switch. agency_owner, performance and
 *   client_admin: the client must always be able to stop its own ads, and those who run them must
 *   be able to stop them at once.
 *
 * Client Portal (ADR 0039) adds no grant: every portal page and action maps to a permission the
 * client roles already hold for the reasons above, and the portal hides what a role lacks.
 * - Home and reports (weekly summary, open anomalies read-only, marketing-daily CSV):
 *   analytics.read, all three client roles. Acknowledging an anomaly (analytics.manage) stays in
 *   the agency's console.
 * - Bookings: booking.read for all three, without personal data; confirm and cancel need
 *   booking.write (client_admin only).
 * - Approvals: content.approve and pipeline.approve (client_admin, client_approver), through the
 *   modules' own decision routes. client_viewer sees what waits, read-only.
 * - Pipeline headline (open value, won this year): pipeline.read, all three client roles.
 * - Kill switch card on the home page (ADR 0042): media.kill, client_admin only; every client role
 *   sees the stopped state through media.read.
 * GET /v1/me returns each membership's permissions (from this table), so the portal decides what
 * to show from the same source the API enforces.
 *
 * Growth Content Loop (ADR 0040): trends, the lead scorecard and the brand playbook.
 * - growth.read: everyone who reads the brand (as content.read) sees its trend board, scorecard and
 *   playbook; they hold aggregates and public business information only.
 * - growth.write: records trend signals, marks them used or dismissed, proposes lessons and their
 *   retirement and sets the landing pages and freshness settings: the content authors
 *   (content.write), client_admin and performance, who read the results and propose what to learn
 *   from them.
 * - growth.inbox.manage: makes and revokes the send-only keys of the inspiration board (ADR 0077),
 *   which let a bot or script add links to one brand: whoever answers for what may reach the brand's
 *   board without a person typing it. agency_owner for the agency, client_admin for the client.
 * - Approving a lesson (or its retirement) needs content.approve: a lesson steers every future
 *   post, so it is signed off by the people who sign the posts off. No new permission.
 *
 * Insight (ADR 0035): research evidence, findings and personas. Evidence is de-identified public
 * text or aggregates of the brand's own data; personas never segment by health condition.
 * - insight.read: every role (as content.read and growth.read): the evidence list, findings with
 *   their strength, personas, the owned-audience read model and leads per persona.
 * - insight.write: records evidence, proposes findings and personas, submits personas for
 *   confirmation and retires them: the people who research and author the brand's strategy
 *   (ACTION_PLAN §8.15.9): agency_owner, strategist and creative. Not client_admin: the client
 *   confirms personas rather than authoring the research behind them.
 * - Confirming or rejecting a persona needs brand.profile.approve: a persona is brand knowledge
 *   like the profile, signed off by the Creative Director side and the client (§8.15.4: the client
 *   confirms personas). No new permission: it would hold exactly the same roles.
 *
 * Website launches (ADR 0044 as amended by ADR 0047, ACTION_PLAN §8.15.9): the launch project,
 * its intake brief and stage machine. Research is the brand's research program below.
 * - web.launch.read: every role (as insight.read): the project, its stage, history and the brand
 *   research it waits on or consumed.
 * - web.launch.manage: §8.15.9 gives it to agency_owner and strategist, who run the launch:
 *   intake, approving the intake, going back a stage and starting the strategy on approved
 *   research.
 * - The launch-level persona gate (web.launch.approve_client) is gone (ADR 0047): the client still
 *   confirms each persona (brand.profile.approve, ADR 0035), and the dossier check
 *   personas_per_audience needs a confirmed persona per scope audience before research is
 *   submitted.
 *
 * The client read (ADR 0079): the client's exact words about their website's design and the
 * agency's private understanding of them. No client role holds either, unlike the launch.
 * - web.client_read.read: the agency roles that design and build: agency_owner, strategist,
 *   creative, engineer.
 * - web.client_read.write: who talks to the client and designs: agency_owner, strategist, creative.
 *
 * Brand research (ADR 0047): one research program per brand, shared by the content, ads, B2B and
 * web engines: the scope, keywords, competitors, opportunities, GEO and performance baselines and
 * the Research Dossier with its one gate. Competitor and GEO data are public business
 * information; nothing here is personal data. The same role spread as the launch permissions it
 * replaces for research, so nobody gains or loses access in the move.
 * - research.read: every role (as insight.read and web.launch.read): the program, its scope and
 *   progress, every artefact and the Research Dossier.
 * - research.write: agency_owner and strategist (as web.launch.manage), who research the market:
 *   the scope, recording artefacts, sending opportunities to content, measurements and waivers.
 *   Not creative: creative's sign-off in research is persona confirmation (brand.profile.approve).
 * - research.manage: agency_owner and strategist: submitting the dossier, deciding the
 *   research_approved gate (approval kind web.research.dossier_approved, decided in this module
 *   only) and reopening approved research. Separate from research.write so the gate can move to
 *   a narrower set of roles without touching who records research.
 *
 * Local Search (ADR 0050): Google Business Profile listings and ratings, the brand's own reviews
 * (de-identified on import), owner replies, review requests, area page ideas and GEO fact checks.
 * Review requests name a contact by reference only; nothing here is posted or sent by the system.
 * - local_search.read: every role (as content.read and research.read): listings, ratings, reviews
 *   without reviewer names, replies, requests, area pages and the GEO view.
 * - local_search.write: records listings, ratings and review imports, drafts replies and requests,
 *   submits them, marks them posted or sent after doing it by hand, resolves escalations, plans
 *   area pages and records GEO fact checks: the people who run the brand's reputation and local
 *   presence: agency_owner, strategist, creative (writes replies in the brand's voice), ops (the
 *   Commerce & Community Lead handles reviews, ACTION_PLAN §9.4) and client_admin.
 * - local_search.approve: signs off a public reply or a request before a person posts or sends it,
 *   in the client's name: as content.approve (agency_owner, creative, client_admin,
 *   client_approver). Decided in this module only (approval kinds local_search.review_reply and
 *   local_search.review_request are module-decided), never through the generic approvals route.
 *
 * Members and budget (ADR 0048). Who belongs to a tenant is personal data (names, emails), and
 * changing it changes who can see the client's data:
 * - member.read: the member list and open invitations: the people who run the account
 *   (agency_owner, strategist) and the client's admin, who runs the client's own team.
 * - member.manage: invites (one-time links), role changes, removals and revoking links:
 *   agency_owner for every role, client_admin for client roles only (so a client can run its own
 *   team but never grant itself agency access). The role limit is a domain rule in the tenancy
 *   module (mayManageRole), checked on every call; nobody changes or removes their own membership.
 * - budget.read: the tenant's monthly AI/API spend cap and month-to-date spend: the agency side
 *   that runs the account and the platform (agency_owner, strategist, engineer, performance).
 *   Setting the cap is a platform-operator action (access.platform), not a tenant permission.
 * Creating tenants, suspending them and setting budgets need a platform operator
 * (core.platform_operators, granted by SQL only), never a tenant role.
 */
const GRANTS: Readonly<Record<Role, readonly Permission[]>> = {
  agency_owner: [
    'tenant.read',
    'audit.verify',
    'approval.read',
    'approval.decide',
    'brand.read',
    'brand.write',
    'brand.promotion.write',
    'brand.profile.approve',
    'brand.erase',
    'analytics.read',
    'analytics.manage',
    'booking.read',
    'booking.write',
    'booking.manage',
    'booking.customer.read',
    'pipeline.read',
    'pipeline.write',
    'pipeline.approve',
    'content.read',
    'content.draft.read',
    'content.write',
    'content.review',
    'content.approve',
    'content.publish.manage',
    'feedback.read',
    'feedback.write',
    'feedback.approve',
    'growth.read',
    'growth.write',
    'growth.inbox.manage',
    'insight.read',
    'insight.write',
    'media.read',
    'media.write',
    'media.approve',
    'media.kill',
    'web.launch.read',
    'web.launch.manage',
    'web.client_read.read',
    'web.client_read.write',
    'research.read',
    'research.write',
    'research.manage',
    'local_search.read',
    'local_search.write',
    'local_search.approve',
    'member.read',
    'member.manage',
    'budget.read',
  ],
  strategist: [
    'tenant.read',
    'approval.read',
    'approval.decide',
    'brand.read',
    'brand.write',
    'brand.promotion.write',
    'analytics.read',
    'analytics.manage',
    'booking.read',
    'pipeline.read',
    'pipeline.write',
    'pipeline.approve',
    'content.read',
    'content.draft.read',
    'content.write',
    'feedback.read',
    'feedback.write',
    'growth.read',
    'growth.write',
    'insight.read',
    'insight.write',
    'media.read',
    'media.write',
    'web.launch.read',
    'web.launch.manage',
    'web.client_read.read',
    'web.client_read.write',
    'research.read',
    'research.write',
    'research.manage',
    'local_search.read',
    'local_search.write',
    'member.read',
    'budget.read',
  ],
  creative: [
    'tenant.read',
    'approval.read',
    'approval.decide',
    'brand.read',
    'brand.write',
    'brand.promotion.write',
    'brand.profile.approve',
    'analytics.read',
    'pipeline.read',
    'content.read',
    'content.draft.read',
    'content.write',
    'content.review',
    'content.approve',
    'feedback.read',
    'feedback.write',
    'feedback.approve',
    'growth.read',
    'growth.write',
    'insight.read',
    'insight.write',
    'media.read',
    'web.launch.read',
    'web.client_read.read',
    'web.client_read.write',
    'research.read',
    'local_search.read',
    'local_search.write',
    'local_search.approve',
  ],
  // Engineers operate the platform; they do not approve or author client-facing material.
  engineer: [
    'tenant.read',
    'audit.verify',
    'approval.read',
    'brand.read',
    'analytics.read',
    'booking.read',
    'content.read',
    'content.draft.read',
    'feedback.read',
    'growth.read',
    'insight.read',
    'media.read',
    'web.launch.read',
    'web.client_read.read',
    'research.read',
    'local_search.read',
    'budget.read',
  ],
  performance: [
    'tenant.read',
    'approval.read',
    'approval.decide',
    'brand.read',
    'analytics.read',
    'analytics.manage',
    'booking.read',
    'content.read',
    'content.draft.read',
    'feedback.read',
    'growth.read',
    'growth.write',
    'insight.read',
    'media.read',
    'media.write',
    'media.approve',
    'media.kill',
    'web.launch.read',
    'research.read',
    'local_search.read',
    'budget.read',
  ],
  // Ops runs the booking desk (the schedule, the catalogue, contacting customers) and keeps the
  // B2B pipeline's records; it does not approve outreach or proposals.
  ops: [
    'tenant.read',
    'approval.read',
    'approval.decide',
    'brand.read',
    'analytics.read',
    'booking.read',
    'booking.write',
    'booking.manage',
    'booking.customer.read',
    'pipeline.read',
    'pipeline.write',
    'content.read',
    'content.draft.read',
    'feedback.read',
    'feedback.write',
    'growth.read',
    'insight.read',
    'media.read',
    'web.launch.read',
    'research.read',
    'local_search.read',
    'local_search.write',
  ],
  client_admin: [
    'tenant.read',
    'audit.verify',
    'approval.read',
    'approval.decide',
    'brand.read',
    'brand.write',
    'brand.promotion.write',
    'brand.profile.approve',
    'brand.erase',
    'analytics.read',
    'analytics.manage',
    'booking.read',
    'booking.write',
    'booking.manage',
    'booking.customer.read',
    'pipeline.read',
    'pipeline.write',
    'pipeline.approve',
    'content.read',
    'content.approve',
    'content.publish.manage',
    'feedback.read',
    'feedback.write',
    'feedback.approve',
    'growth.read',
    'growth.write',
    'growth.inbox.manage',
    'insight.read',
    'media.read',
    'media.write',
    'media.approve',
    'media.kill',
    'web.launch.read',
    'research.read',
    'local_search.read',
    'local_search.write',
    'local_search.approve',
    'member.read',
    'member.manage',
  ],
  client_approver: [
    'tenant.read',
    'approval.read',
    'approval.decide',
    'brand.read',
    'brand.profile.approve',
    'brand.promotion.write',
    'analytics.read',
    'booking.read',
    'pipeline.read',
    'pipeline.approve',
    'content.read',
    'content.approve',
    'feedback.read',
    'feedback.approve',
    'growth.read',
    'insight.read',
    'media.read',
    'web.launch.read',
    'research.read',
    'local_search.read',
    'local_search.approve',
  ],
  client_viewer: [
    'tenant.read',
    'approval.read',
    'brand.read',
    'analytics.read',
    'booking.read',
    'pipeline.read',
    'content.read',
    'feedback.read',
    'growth.read',
    'insight.read',
    'media.read',
    'web.launch.read',
    'research.read',
    'local_search.read',
  ],
};

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function roleGrants(role: Role, permission: Permission): boolean {
  return GRANTS[role].includes(permission);
}

/** Every permission the role holds, in catalogue order (`PERMISSIONS`). */
export function grantedPermissions(role: Role): Permission[] {
  return PERMISSIONS.filter((permission) => roleGrants(role, permission));
}
