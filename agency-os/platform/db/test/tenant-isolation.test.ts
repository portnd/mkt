/**
 * Tenant isolation suite (ENGINEERING_STANDARDS §4.3). Structural checks run over
 * EVERY table, so a new table without RLS fails CI automatically.
 */
import { uuidV7Generator, type TenantId } from '@agency-os/kernel';
import { sql, type RawBuilder } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAccessScope, type ScopedTransaction } from '../src/access-scope.js';
import type { Database } from '../src/database.js';
import {
  appDatabase,
  asAdmin,
  databaseAs,
  postgres,
  seedTenantWithMember,
  type SeededTenant,
} from './support.js';

/** Every schema that holds tenant tables. The catalog guard below fails when a new one appears. */
const APPLICATION_SCHEMAS = [
  'analytics',
  'booking',
  'brand_brain',
  'content',
  'core',
  'feedback',
  'growth',
  'insight',
  'local_search',
  'media',
  'onboarding',
  'pipeline',
  'reporting',
  'vault',
  'web',
];

/**
 * A pg_policies row that limits rows to one tenant: the request scope for agency_app, or the
 * sealed agent scope (migration 0024) for agency_agent_reader's read-only policies. The reader's
 * policies must never go back to current_tenant_id(): agent SQL can rewrite that setting.
 */
const TENANT_SCOPED_POLICY = `(
  (coalesce(qual, '') LIKE '%core.current_tenant_id()%'
    AND (with_check IS NULL OR with_check LIKE '%core.current_tenant_id()%')
    AND NOT (roles @> ARRAY['agency_agent_reader']::name[]))
  OR (roles = ARRAY['agency_agent_reader']::name[] AND cmd = 'SELECT'
    AND qual LIKE '%analytics.agent_tenant_id()%'))`;

/** Schemas PostgreSQL itself owns; everything else is ours and is checked. */
const SYSTEM_SCHEMA_FILTER = `n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\\_%'`;

type AdminClient = Parameters<Parameters<typeof asAdmin>[0]>[0];

/** What `seedAnalytics` created for one tenant, so tests can aim at exactly those rows. */
interface AnalyticsSeed {
  readonly tenantId: TenantId;
  readonly brandId: string;
  readonly credentialId: string;
  readonly searchConsoleId: string;
  readonly ga4Id: string;
  readonly metaAdsId: string;
  readonly syncRunId: string;
}

/**
 * One row in every analytics and vault table for a tenant's brand (migrations 0013–0020): a
 * sealed Meta token, one connection per provider, a sync run, a fact row per source and an
 * anomaly. The vault bytes only have to satisfy the length checks; nothing here decrypts.
 */
async function seedAnalytics(
  client: AdminClient,
  tenantId: TenantId,
  brandId: string,
): Promise<AnalyticsSeed> {
  const credentialId = uuidV7Generator.next();
  const searchConsoleId = uuidV7Generator.next();
  const ga4Id = uuidV7Generator.next();
  const metaAdsId = uuidV7Generator.next();
  const syncRunId = uuidV7Generator.next();
  await client.query(
    `INSERT INTO vault.credentials (id, tenant_id, provider, purpose, label, key_id, wrapped_key, iv,
       ciphertext, auth_tag, rotate_after, created_by_type, created_by_id)
     VALUES ($1, $2, 'meta_ads', 'read', 'Meta read token', 'seed-key', decode(repeat('01', 384), 'hex'),
       decode(repeat('02', 12), 'hex'), decode(repeat('03', 32), 'hex'), decode(repeat('04', 16), 'hex'),
       now() + interval '90 days', 'system', 'seed')`,
    [credentialId, tenantId],
  );
  await client.query(
    `INSERT INTO analytics.connections (id, tenant_id, brand_id, provider, external_account, credential_id, history_start)
     VALUES ($1, $4, $5, 'search_console', 'sc-domain:example.com', NULL, '2026-01-01'),
            ($2, $4, $5, 'ga4', 'properties/1', NULL, '2026-01-01'),
            ($3, $4, $5, 'meta_ads', 'act_1', $6, '2026-01-01')`,
    [searchConsoleId, ga4Id, metaAdsId, tenantId, brandId, credentialId],
  );
  await client.query(
    `INSERT INTO analytics.sync_runs (id, tenant_id, connection_id, window_start, window_end, status,
       rows_written, workflow_id, started_at, finished_at)
     VALUES ($1, $2, $3, '2026-11-01', '2026-11-07', 'succeeded', 3, 'analytics-sync-seed', now(), now())`,
    [syncRunId, tenantId, searchConsoleId],
  );
  await client.query(
    `INSERT INTO analytics.search_console_daily (tenant_id, connection_id, date, page, query, country,
       device, clicks, impressions, position, sync_run_id)
     VALUES ($1, $2, '2026-11-01', 'https://example.com/', 'sound bath', 'tha', 'MOBILE', 5, 100, 3.5, $3)`,
    [tenantId, searchConsoleId, syncRunId],
  );
  await client.query(
    `INSERT INTO analytics.search_console_site_daily (tenant_id, connection_id, date, clicks,
       impressions, position, sync_run_id)
     VALUES ($1, $2, '2026-11-01', 5, 100, 3.5, $3)`,
    [tenantId, searchConsoleId, syncRunId],
  );
  await client.query(
    `INSERT INTO analytics.ga4_daily (tenant_id, connection_id, date, channel_group, source, medium,
       campaign, landing_page, device, sessions, total_users, new_users, engaged_sessions, key_events,
       revenue_minor, currency, sync_run_id)
     VALUES ($1, $2, '2026-11-01', 'Organic Search', 'google', 'organic', '(not set)', '/', 'mobile',
       10, 8, 4, 6, 1, 250000, 'THB', $3)`,
    [tenantId, ga4Id, syncRunId],
  );
  await client.query(
    `INSERT INTO analytics.meta_ads_daily (tenant_id, connection_id, date, campaign_id, campaign_name,
       impressions, clicks, spend_minor, currency, leads, purchases, purchase_value_minor, sync_run_id)
     VALUES ($1, $2, '2026-11-01', '1200', 'Campaign', 1000, 20, 50000, 'THB', 2, 1, 250000, $3)`,
    [tenantId, metaAdsId, syncRunId],
  );
  await client.query(
    `INSERT INTO analytics.anomalies (id, tenant_id, brand_id, metric, date, value, expected,
       deviation_pct, z_score, baseline_size, direction, severity, detected_by)
     VALUES ($1, $2, $3, 'sessions', '2026-11-01', 10, 20, -50, -3.5, 4, 'down', 'warning', 'seed')`,
    [uuidV7Generator.next(), tenantId, brandId],
  );
  return { tenantId, brandId, credentialId, searchConsoleId, ga4Id, metaAdsId, syncRunId };
}

/**
 * Every privilege granted explicitly to `role`, as sorted lines such as
 * `SELECT analytics.connections(id, status)` (a column grant) or `USAGE SCHEMA vault`. It reads
 * the ACLs rather than has_*_privilege, so a new grant shows up even where an existing grant
 * already covers it.
 */
async function grantsTo(role: string, schemas?: readonly string[]): Promise<string[]> {
  return asAdmin(async (client) => {
    const result = await client.query<{ line: string }>(
      `WITH objects AS (
         SELECT a.privilege_type || ' SCHEMA ' || n.nspname AS line, n.nspname AS schema
           FROM pg_namespace n, aclexplode(n.nspacl) a
          WHERE a.grantee = $1::regrole
         UNION ALL
         SELECT a.privilege_type || ' ' || n.nspname || '.' || c.relname, n.nspname
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
          WHERE a.grantee = $1::regrole
         UNION ALL
         SELECT a.privilege_type || ' ' || n.nspname || '.' || c.relname
                  || '(' || string_agg(att.attname, ', ' ORDER BY att.attname) || ')', n.nspname
           FROM pg_attribute att
           JOIN pg_class c ON c.oid = att.attrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(att.attacl) a
          WHERE a.grantee = $1::regrole AND NOT att.attisdropped
          GROUP BY a.privilege_type, n.nspname, c.relname
         UNION ALL
         SELECT a.privilege_type || ' ' || p.oid::regprocedure::text, n.nspname
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace, aclexplode(p.proacl) a
          WHERE a.grantee = $1::regrole
       )
       SELECT line FROM objects WHERE $2::text[] IS NULL OR schema = ANY($2) ORDER BY line COLLATE "C"`,
      [role, schemas ?? null],
    );
    return result.rows.map((row) => row.line);
  });
}

/**
 * One row in every local_search table for a tenant's brand (migration 0048): a listing with a
 * rating snapshot, an escalated review with a reply draft, a review request, an area page (on the
 * seeded content item) and a GEO fact check.
 */
async function seedLocalSearch(
  client: AdminClient,
  tenantId: string,
  brandId: string,
  itemId: string,
): Promise<void> {
  const locationId = uuidV7Generator.next();
  const reviewId = uuidV7Generator.next();
  await client.query(
    `INSERT INTO local_search.locations (id, tenant_id, brand_id, place_id, name, created_by_type, created_by_id)
     VALUES ($1, $2, $3, 'ChIJseedplace01', 'Listing', 'system', 'seed')`,
    [locationId, tenantId, brandId],
  );
  await client.query(
    `INSERT INTO local_search.rating_snapshots (id, tenant_id, brand_id, location_id, captured_on, rating_x100, review_count, source, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, $4, '2026-12-01', 470, 12, 'manual', 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, brandId, locationId],
  );
  await client.query(
    `INSERT INTO local_search.performance_periods (id, tenant_id, brand_id, location_id, period_start, period_end, search_mobile, search_desktop, maps_mobile, maps_desktop, calls, messages, bookings, directions, website_clicks, source, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, $4, '2026-11-01', '2026-11-30', 10, 2, 8, 1, 3, 0, 0, 4, 5, 'manual', 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, brandId, locationId],
  );
  await client.query(
    `INSERT INTO local_search.search_terms (id, tenant_id, brand_id, location_id, period_start, period_end, term, impressions, impressions_is_upper_bound, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, $4, '2026-11-01', '2026-11-30', 'ร้านเล็บ', 15, true, 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, brandId, locationId],
  );
  await client.query(
    `INSERT INTO local_search.reviews (id, tenant_id, brand_id, location_id, external_hash, rating, reviewed_on, body, escalation, escalated_at, imported_by_type, imported_by_id)
     VALUES ($1, $2, $3, $4, repeat('a', 64), 2, '2026-11-30', 'รอนาน', 'open', now(), 'system', 'seed')`,
    [reviewId, tenantId, brandId, locationId],
  );
  await client.query(
    `INSERT INTO local_search.review_replies (id, tenant_id, brand_id, review_id, body, created_by_type, created_by_id)
     VALUES ($1, $2, $3, $4, 'ขออภัยค่ะ', 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, brandId, reviewId],
  );
  await client.query(
    `INSERT INTO local_search.review_requests (id, tenant_id, brand_id, location_id, contact_kind, contact_ref, trigger_kind, channel, created_by_type, created_by_id)
     VALUES ($1, $2, $3, $4, 'external', 'INV-1', 'manual', 'line', 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, brandId, locationId],
  );
  await client.query(
    `INSERT INTO local_search.area_pages (id, tenant_id, brand_id, area, area_key, keywords, content_item_id, created_by_type, created_by_id)
     VALUES ($1, $2, $3, 'ลำปาง', 'ลำปาง', '{โซลาร์ ลำปาง}', $4, 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, brandId, itemId],
  );
  await client.query(
    `INSERT INTO local_search.geo_fact_checks (id, tenant_id, brand_id, assistant, observed_on, question, answer_excerpt, topic, profile_fact, verdict, status, created_by_type, created_by_id)
     VALUES ($1, $2, $3, 'chatgpt', '2026-12-01', 'Q', 'A', 'price', 'P', 'accurate', 'no_action', 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, brandId],
  );
}

/** One row in every reporting table for a tenant's brand (migration 0054). */
async function seedReporting(
  client: AdminClient,
  tenantId: string,
  brandId: string,
): Promise<void> {
  const baselineId = uuidV7Generator.next();
  await client.query(
    `INSERT INTO reporting.baselines (id, tenant_id, brand_id, marketing_start, window_days, window_start, window_end, captured_by_type, captured_by_id)
     VALUES ($1, $2, $3, '2026-11-01', 28, '2026-10-04', '2026-10-31', 'system', 'seed')`,
    [baselineId, tenantId, brandId],
  );
  await client.query(
    `INSERT INTO reporting.baseline_metrics (tenant_id, brand_id, baseline_id, metric, status, value, covered_days)
     VALUES ($1, $2, $3, 'inquiries', 'measured', 28, 28)`,
    [tenantId, brandId, baselineId],
  );
  await client.query(
    `INSERT INTO reporting.metric_observations (id, tenant_id, brand_id, metric, period_start, period_end, value, source, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, 'line_friends', '2026-10-31', '2026-10-31', 120, 'client', 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, brandId],
  );
}

/** One row in every booking table for a tenant's brand (migration 0019). */
/**
 * One row in every web table for a tenant's brand (migrations 0031 and 0032): a launch project in
 * research with its stage change and brief, the brand's research program with its scope, research
 * artefacts written the ADR 0047 way (program_id, no project_id), a performance run and a dossier.
 */
async function seedWeb(
  client: AdminClient,
  tenantId: string,
  brandId: string,
  links: { readonly evidenceId: string; readonly personaId: string; readonly itemId: string },
): Promise<void> {
  const projectId = uuidV7Generator.next();
  const keywordId = uuidV7Generator.next();
  const competitorId = uuidV7Generator.next();
  const opportunityId = uuidV7Generator.next();
  const questionId = uuidV7Generator.next();
  await client.query(
    `INSERT INTO web.launch_projects (id, tenant_id, brand_id, stage, brief_version, approved_brief_version, created_by_type, created_by_id)
     VALUES ($1, $2, $3, 'research', 1, 1, 'system', 'seed')`,
    [projectId, tenantId, brandId],
  );
  await client.query(
    `INSERT INTO web.launch_stage_changes (id, tenant_id, project_id, to_stage, action, actor_type, actor_id, occurred_at)
     VALUES ($1, $2, $3, 'intake', 'created', 'system', 'seed', now())`,
    [uuidV7Generator.next(), tenantId, projectId],
  );
  await client.query(
    `INSERT INTO web.launch_briefs (id, tenant_id, project_id, version, goals, audiences, baseline, created_by_type, created_by_id)
     VALUES ($1, $2, $3, 1, '{More bookings}', '[{"audience":"b2c"}]', '{}', 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, projectId],
  );
  const programId = uuidV7Generator.next();
  await client.query(
    `INSERT INTO web.research_programs (id, tenant_id, brand_id, stage, scope_version, created_by_type, created_by_id)
     VALUES ($1, $2, $3, 'collecting', 1, 'system', 'seed')`,
    [programId, tenantId, brandId],
  );
  await client.query(
    `INSERT INTO web.research_scopes (id, tenant_id, program_id, version, goals, audiences, baseline, created_by_type, created_by_id)
     VALUES ($1, $2, $3, 1, '{More bookings}', '[{"audience":"b2c"}]', '{}', 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, programId],
  );
  await client.query(
    `INSERT INTO web.keywords (id, tenant_id, program_id, query, language, intent, cluster, source, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, 'sound bath bangkok', 'en', 'local', 'sound bath', 'search_console', 'system', 'seed')`,
    [keywordId, tenantId, programId],
  );
  await client.query(
    `INSERT INTO web.competitors (id, tenant_id, program_id, name, site_url, host, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, 'Rival', 'https://rival.example/', 'rival.example', 'system', 'seed')`,
    [competitorId, tenantId, programId],
  );
  await client.query(
    `INSERT INTO web.competitor_gaps (id, tenant_id, program_id, competitor_id, topic, page_url, evidence_id, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, $4, 'Prices', 'https://rival.example/prices', $5, 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, programId, competitorId, links.evidenceId],
  );
  await client.query(
    `INSERT INTO web.content_opportunities (id, tenant_id, program_id, title, cluster, intent, audience, status, content_item_id, sent_at, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, 'Prices explained', 'sound bath', 'commercial', 'b2c', 'active', $4, now(), 'system', 'seed')`,
    [opportunityId, tenantId, programId, links.itemId],
  );
  await client.query(
    `INSERT INTO web.opportunity_keywords (tenant_id, opportunity_id, keyword_id) VALUES ($1, $2, $3)`,
    [tenantId, opportunityId, keywordId],
  );
  await client.query(
    `INSERT INTO web.opportunity_personas (tenant_id, opportunity_id, persona_id) VALUES ($1, $2, $3)`,
    [tenantId, opportunityId, links.personaId],
  );
  await client.query(
    `INSERT INTO web.opportunity_evidence (tenant_id, opportunity_id, evidence_id) VALUES ($1, $2, $3)`,
    [tenantId, opportunityId, links.evidenceId],
  );
  await client.query(
    `INSERT INTO web.geo_questions (id, tenant_id, program_id, question, question_key, language, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, 'Best sound bath?', 'best sound bath?', 'en', 'system', 'seed')`,
    [questionId, tenantId, programId],
  );
  await client.query(
    `INSERT INTO web.geo_observations (id, tenant_id, program_id, question_id, assistant, observed_on, brand_mentioned, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, $4, 'gemini', '2026-12-01', false, 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, programId, questionId],
  );
  await client.query(
    `INSERT INTO web.geo_baselines (id, tenant_id, program_id, captured_on, summary, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, '2026-12-01', '{}', 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, programId],
  );
  await client.query(
    `INSERT INTO web.performance_runs (id, tenant_id, program_id, url, strategy, status, requested_by_type, requested_by_id, requested_at)
     VALUES ($1, $2, $3, 'https://brand.example/', 'mobile', 'requested', 'system', 'seed', now())`,
    [uuidV7Generator.next(), tenantId, programId],
  );
  await client.query(
    `INSERT INTO web.research_dossiers (id, tenant_id, program_id, version, content, sha256, created_by_type, created_by_id)
     VALUES ($1, $2, $3, 1, '{}', repeat('a', 64), 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, programId],
  );
  const checkId = uuidV7Generator.next();
  const designId = uuidV7Generator.next();
  await client.query(
    `INSERT INTO web.client_reads (id, tenant_id, brand_id, version, summary, priorities, meanings, set_aside, tensions, rules, open_questions, created_by_type, created_by_id)
     VALUES ($1, $2, $3, 1, 'Soft and professional', '{Trust}', '[]', '[]', '[]', '[]', '{}', 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, brandId],
  );
  await client.query(
    `INSERT INTO web.design_checks (id, tenant_id, brand_id, read_version, design_name, design_look, outcome, answers, differences, created_by_type, created_by_id)
     VALUES ($1, $2, $3, 1, 'Home', 'White page', 'ready', '[]', '[]', 'system', 'seed')`,
    [checkId, tenantId, brandId],
  );
  await client.query(
    `INSERT INTO web.shown_designs (id, tenant_id, brand_id, round, name, look, shown_on, check_id, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, '1', 'Home', 'White page', '2026-12-01', $4, 'system', 'seed')`,
    [designId, tenantId, brandId, checkId],
  );
  await client.query(
    `INSERT INTO web.client_statements (id, tenant_id, brand_id, voice, quote, said_on, shown_design_id, verdict, recorded_by_type, recorded_by_id)
     VALUES ($1, $2, $3, 'client', 'Not yet', '2026-12-01', $4, 'rejected', 'system', 'seed')`,
    [uuidV7Generator.next(), tenantId, brandId, designId],
  );
}

async function seedBooking(client: AdminClient, tenantId: string, brandId: string): Promise<void> {
  const [serviceId, providerId, areaId, customerId, bookingId] = Array.from({ length: 5 }, () =>
    uuidV7Generator.next(),
  );
  await client.query(
    `INSERT INTO booking.settings (id, tenant_id, brand_id, late_cancellation_hours) VALUES ($1, $2, $3, 24)`,
    [uuidV7Generator.next(), tenantId, brandId],
  );
  await client.query(
    `INSERT INTO booking.services (id, tenant_id, brand_id, name, duration_minutes, price_minor, currency, audience)
     VALUES ($1, $2, $3, 'Sound bath', 60, 250000, 'THB', 'b2c')`,
    [serviceId, tenantId, brandId],
  );
  await client.query(
    `INSERT INTO booking.providers (id, tenant_id, brand_id, display_name) VALUES ($1, $2, $3, 'Practitioner')`,
    [providerId, tenantId, brandId],
  );
  await client.query(
    `INSERT INTO booking.provider_services (tenant_id, brand_id, provider_id, service_id) VALUES ($1, $2, $3, $4)`,
    [tenantId, brandId, providerId, serviceId],
  );
  await client.query(
    `INSERT INTO booking.areas (id, tenant_id, brand_id, name, travel_minutes) VALUES ($1, $2, $3, 'Sathorn', 30)`,
    [areaId, tenantId, brandId],
  );
  await client.query(
    `INSERT INTO booking.weekly_hours (id, tenant_id, brand_id, provider_id, weekday, start_minute, end_minute)
     VALUES ($1, $2, $3, $4, 1, 540, 1080)`,
    [uuidV7Generator.next(), tenantId, brandId, providerId],
  );
  await client.query(
    `INSERT INTO booking.time_off (id, tenant_id, brand_id, provider_id, period)
     VALUES ($1, $2, $3, $4, tstzrange('2027-01-01', '2027-01-02', '[)'))`,
    [uuidV7Generator.next(), tenantId, brandId, providerId],
  );
  await client.query(
    `INSERT INTO booking.customers (id, tenant_id, brand_id, key_id, personal_data, created_by_type, created_by_id)
     VALUES ($1, $2, $3, 'k1', decode(repeat('00', 40), 'hex'), 'system', 'seed')`,
    [customerId, tenantId, brandId],
  );
  await client.query(
    `INSERT INTO booking.bookings (id, tenant_id, brand_id, service_id, provider_id, area_id, customer_id,
       starts_at, ends_at, blocked, status, channel, price_minor, currency, created_by_type, created_by_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, '2027-01-04T03:00:00Z', '2027-01-04T04:00:00Z',
       tstzrange('2027-01-04T02:30:00Z', '2027-01-04T04:30:00Z', '[)'), 'confirmed', 'console', 250000, 'THB', 'system', 'seed')`,
    [bookingId, tenantId, brandId, serviceId, providerId, areaId, customerId],
  );
  await client.query(
    `INSERT INTO booking.reminders (id, tenant_id, booking_id, kind, session_starts_at, due_at, recorded_at)
     VALUES ($1, $2, $3, '24h', '2027-01-04T03:00:00Z', '2027-01-03T03:00:00Z', now())`,
    [uuidV7Generator.next(), tenantId, bookingId],
  );
}

interface TableSecurity {
  table: string;
  rls: boolean;
  forced: boolean;
  policies: number;
  hasTenantId: boolean;
}

async function tableSecurity(): Promise<TableSecurity[]> {
  return asAdmin(async (client) => {
    const result = await client.query<TableSecurity>(
      `SELECT n.nspname || '.' || c.relname AS table,
              c.relrowsecurity AS rls,
              c.relforcerowsecurity AS forced,
              (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
              EXISTS (SELECT 1 FROM pg_attribute a
                       WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped) AS "hasTenantId"
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r', 'p') AND n.nspname = ANY($1)
        ORDER BY (n.nspname || '.' || c.relname) COLLATE "C"`,
      [APPLICATION_SCHEMAS],
    );
    return result.rows;
  });
}

describe('structural guarantees (every table)', () => {
  it('finds the application tables', async () => {
    expect((await tableSecurity()).map((t) => t.table)).toEqual([
      'analytics.agent_scopes',
      'analytics.anomalies',
      'analytics.connections',
      'analytics.ga4_daily',
      'analytics.meta_ads_daily',
      'analytics.search_console_daily',
      'analytics.search_console_site_daily',
      'analytics.sync_runs',
      'booking.areas',
      'booking.bookings',
      'booking.customers',
      'booking.provider_services',
      'booking.providers',
      'booking.reminders',
      'booking.services',
      'booking.settings',
      'booking.time_off',
      'booking.weekly_hours',
      'brand_brain.brands',
      'brand_brain.document_chunks',
      'brand_brain.documents',
      'brand_brain.profile_extractions',
      'brand_brain.profiles',
      'brand_brain.promotions',
      'content.channel_accounts',
      'content.channel_posts',
      'content.channel_weeks',
      'content.idea_batches',
      'content.ideas',
      'content.instagram_post_reads',
      'content.item_embeddings',
      'content.item_media',
      'content.item_metrics',
      'content.item_reviews',
      'content.items',
      'content.media_assets',
      'content.media_reviews',
      'content.production_helpers',
      'content.production_jobs',
      'content.publications',
      'content.weekly_idea_settings',
      'content.workshop_files',
      'core.approval_requests',
      'core.audit_chain_heads',
      'core.audit_events',
      'core.cost_entries',
      'core.invitations',
      'core.memberships',
      'core.outbox_events',
      'core.platform_operators',
      'core.tenant_budgets',
      'core.tenants',
      'core.users',
      'feedback.gap_document_sources',
      'feedback.gap_documents',
      'feedback.gap_topics',
      'feedback.questions',
      'growth.inbox_questions',
      'growth.inspiration_keys',
      'growth.inspiration_links',
      'growth.lessons',
      'growth.settings',
      'growth.trend_observations',
      'growth.trend_signals',
      'growth.trend_state_changes',
      'insight.evidence',
      'insight.finding_evidence',
      'insight.findings',
      'insight.persona_findings',
      'insight.personas',
      'insight.planner_export_rows',
      'insight.planner_exports',
      'local_search.area_pages',
      'local_search.geo_fact_checks',
      'local_search.locations',
      'local_search.performance_periods',
      'local_search.rating_snapshots',
      'local_search.review_replies',
      'local_search.review_requests',
      'local_search.reviews',
      'local_search.search_terms',
      'media.budget_proposal_changes',
      'media.budget_proposals',
      'media.guardrails',
      'media.spend_caps',
      'onboarding.requirement_statuses',
      'pipeline.accounts',
      'pipeline.brand_settings',
      'pipeline.contacts',
      'pipeline.deals',
      'pipeline.outreach_drafts',
      'pipeline.proposal_lines',
      'pipeline.proposals',
      'reporting.baseline_metrics',
      'reporting.baselines',
      'reporting.metric_observations',
      'vault.credentials',
      'web.client_reads',
      'web.client_statements',
      'web.competitor_gaps',
      'web.competitors',
      'web.content_opportunities',
      'web.design_checks',
      'web.geo_baselines',
      'web.geo_observations',
      'web.geo_questions',
      'web.keywords',
      'web.launch_briefs',
      'web.launch_projects',
      'web.launch_stage_changes',
      'web.opportunity_evidence',
      'web.opportunity_keywords',
      'web.opportunity_personas',
      'web.performance_runs',
      'web.research_dossiers',
      'web.research_programs',
      'web.research_scopes',
      'web.shown_designs',
    ]);
  });

  it('enables and FORCES row-level security with at least one policy on every table', async () => {
    const insecure = (await tableSecurity()).filter((t) => !t.rls || !t.forced || t.policies === 0);
    expect(insecure).toEqual([]);
  });

  it('scopes every tenant_id policy to the current tenant', async () => {
    const tenantTables = (await tableSecurity()).filter((t) => t.hasTenantId).map((t) => t.table);
    const unscoped = await asAdmin(async (client) => {
      const result = await client.query<{ table: string }>(
        `SELECT DISTINCT schemaname || '.' || tablename AS table FROM pg_policies
          WHERE schemaname || '.' || tablename = ANY($1)
            AND NOT ${TENANT_SCOPED_POLICY}
            AND NOT (roles @> ARRAY['agency_outbox_relay']::name[])
            AND schemaname || '.' || tablename <> 'analytics.agent_scopes'
            AND policyname NOT IN ('invitations_provisioner_token_lookup', 'tenant_budgets_provisioner_read',
                                   'production_helpers_token_lookup', 'memberships_provisioner_probe',
                                   'inspiration_keys_token_lookup')`,
        [tenantTables],
      );
      return result.rows.map((row) => row.table);
    });
    // memberships also lets users see their own rows; every other tenant table is tenant-only.
    // The relay's policies, analytics.agent_scopes, the provisioner's token lookup and budget
    // list (ADR 0048) and the production helper key lookup (0072) are the listed exceptions in
    // the next test.
    expect(unscoped).toEqual([]);
  });

  // Catalog guard over EVERY schema, not only the list above: a table with a tenant_id column in
  // a schema this suite has never heard of still needs RLS enabled AND forced, or CI fails.
  it('enables and FORCES row-level security on every tenant_id table in every schema', async () => {
    const tables = await asAdmin(async (client) => {
      const result = await client.query<{ table: string; schema: string; secure: boolean }>(
        `SELECT n.nspname || '.' || c.relname AS table, n.nspname AS schema,
                c.relrowsecurity AND c.relforcerowsecurity AS secure
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
          WHERE c.relkind IN ('r', 'p') AND ${SYSTEM_SCHEMA_FILTER}
          ORDER BY (n.nspname || '.' || c.relname) COLLATE "C"`,
      );
      return result.rows;
    });
    // A justified exception would be listed here with its reason. There is none today.
    const allowedWithoutForcedRls: readonly string[] = [];
    expect(tables.filter((t) => !t.secure && !allowedWithoutForcedRls.includes(t.table))).toEqual(
      [],
    );
    // The guard is not vacuous, and a new schema with tenant data must join APPLICATION_SCHEMAS
    // so the behavioural checks reach it too.
    expect([...new Set(tables.map((t) => t.schema))]).toEqual(APPLICATION_SCHEMAS);
  });

  // A view runs with its owner's rights unless it is security_invoker, and the migration owner is
  // not bound by the readers' policies: such a view would show every tenant's rows.
  it("makes every view security_invoker, so the caller's own RLS applies through it", async () => {
    const views = await asAdmin(async (client) => {
      const result = await client.query<{ view: string; invoker: boolean }>(
        `SELECT n.nspname || '.' || c.relname AS view,
                coalesce(c.reloptions @> ARRAY['security_invoker=true'], false) AS invoker
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE c.relkind IN ('v', 'm') AND ${SYSTEM_SCHEMA_FILTER}
          ORDER BY (n.nspname || '.' || c.relname) COLLATE "C"`,
      );
      return result.rows;
    });
    expect(views).toEqual([
      { view: 'analytics_read.ga4_daily', invoker: true },
      { view: 'analytics_read.marketing_daily', invoker: true },
      { view: 'analytics_read.meta_ads_daily', invoker: true },
      { view: 'analytics_read.search_console_daily', invoker: true },
    ]);
  });

  it('allows cross-tenant access only to the outbox relay (outbox events, confirmed bookings, due connections, published items, live trends, approved lessons, confirmed personas), the provisioner (tenants, budgets, users, one invitation by token) and the waiting route (one production helper by key)', async () => {
    const crossTenant = await asAdmin(async (client) => {
      const result = await client.query<{ table: string; policy: string; roles: string[] }>(
        `SELECT schemaname || '.' || tablename AS table, policyname AS policy, roles::text[] AS roles
           FROM pg_policies
          WHERE schemaname = ANY($1) AND NOT ${TENANT_SCOPED_POLICY}
          ORDER BY policyname`,
        [APPLICATION_SCHEMAS],
      );
      return result.rows;
    });
    // The intended exceptions. Each is also pinned to its columns by the relay's privilege test.
    expect(crossTenant).toEqual([
      // The sealed agent scope (migration 0024): keyed by the caller's own transaction id, and no
      // role holds a privilege on the table, so only its SECURITY DEFINER functions reach it.
      {
        table: 'analytics.agent_scopes',
        policy: 'agent_scopes_expired_delete',
        roles: ['public'],
      },
      {
        table: 'analytics.agent_scopes',
        policy: 'agent_scopes_own_transaction_insert',
        roles: ['public'],
      },
      {
        table: 'analytics.agent_scopes',
        policy: 'agent_scopes_own_transaction_read',
        roles: ['public'],
      },
      // The reminder scan (migration 0019): four columns of confirmed bookings, nothing else.
      {
        table: 'booking.bookings',
        policy: 'bookings_reminder_scan',
        roles: ['agency_outbox_relay'],
      },
      // The channel results schedule (migration 0094): tenant ids of active accounts.
      {
        table: 'content.channel_accounts',
        policy: 'channel_accounts_results_read',
        roles: ['agency_outbox_relay'],
      },
      // The posting schedule (migration 0059): tenant ids of accounts that post by themselves.
      {
        table: 'content.channel_accounts',
        policy: 'channel_accounts_scheduler_read',
        roles: ['agency_outbox_relay'],
      },
      // The sync scheduler (migration 0014): four columns of active connections, nothing else.
      {
        table: 'analytics.connections',
        policy: 'connections_scheduler_read',
        roles: ['agency_outbox_relay'],
      },
      // The inspiration inbox (migration 0088): the one key whose hash the transaction presents,
      // before its tenant is known; every write stays tenant-scoped.
      {
        table: 'growth.inspiration_keys',
        policy: 'inspiration_keys_token_lookup',
        roles: ['agency_app'],
      },
      // Provisioning (migration 0049, ADR 0048), here and below. Each is pinned to its columns by
      // the provisioner's privilege test; every provisioner write is tenant-scoped. The accept
      // path reads the one invitation whose token hash it presents, nothing else.
      {
        table: 'core.invitations',
        policy: 'invitations_provisioner_token_lookup',
        roles: ['agency_provisioner'],
      },
      // The embedding back-fill (migration 0027): tenant ids of published content items only.
      {
        table: 'content.items',
        policy: 'items_scheduler_read',
        roles: ['agency_outbox_relay'],
      },
      // The growth scans (migration 0026): tenant ids of live trends and approved lessons only.
      {
        table: 'growth.lessons',
        policy: 'lessons_scheduler_read',
        roles: ['agency_outbox_relay'],
      },
      // Deleting an account (migration 0077, ADR 0072): whether one named person belongs to other
      // workspaces. The person's id is set for the one query (app.probe_user_id); unset it sees
      // nothing, and it never widens a query that names no one.
      {
        table: 'core.memberships',
        policy: 'memberships_provisioner_probe',
        roles: ['agency_provisioner'],
      },
      {
        table: 'core.outbox_events',
        policy: 'outbox_events_relay_read',
        roles: ['agency_outbox_relay'],
      },
      {
        table: 'core.outbox_events',
        policy: 'outbox_events_relay_update',
        roles: ['agency_outbox_relay'],
      },
      // The persona freshness re-check (migration 0028): tenant ids of confirmed personas only.
      {
        table: 'insight.personas',
        policy: 'personas_scheduler_read',
        roles: ['agency_outbox_relay'],
      },
      // A user may learn whether they are a platform operator: their own row only.
      {
        table: 'core.platform_operators',
        policy: 'platform_operators_own_row',
        roles: ['agency_app'],
      },
      // The production helper's waiting route (migration 0072): the one helper whose key hash the
      // transaction presents, before its tenant is known; every write stays tenant-scoped.
      {
        table: 'content.production_helpers',
        policy: 'production_helpers_token_lookup',
        roles: ['agency_app'],
      },
      // The insights schedule (migration 0085): which tenants have a post out, not what or where.
      {
        table: 'content.publications',
        policy: 'publications_scheduler_read',
        roles: ['agency_outbox_relay'],
      },
      // Operators see every tenant's cap in the tenant list.
      {
        table: 'core.tenant_budgets',
        policy: 'tenant_budgets_provisioner_read',
        roles: ['agency_provisioner'],
      },
      // Operators list every tenant.
      {
        table: 'core.tenants',
        policy: 'tenants_provisioner_read',
        roles: ['agency_provisioner'],
      },
      {
        table: 'growth.trend_signals',
        policy: 'trend_signals_scheduler_read',
        roles: ['agency_outbox_relay'],
      },
      // Users are global identities: an invitee is matched by email, and created once. A person
      // is anonymised only into a tombstone and only if they belong to the tenant in scope
      // (migration 0077, ADR 0072): the policy reaches them through their membership.
      {
        table: 'core.users',
        policy: 'users_provisioner_delete_account',
        roles: ['agency_provisioner'],
      },
      {
        table: 'core.users',
        policy: 'users_provisioner_insert',
        roles: ['agency_provisioner'],
      },
      {
        table: 'core.users',
        policy: 'users_provisioner_read',
        roles: ['agency_provisioner'],
      },
      // The weekly ideas schedule (migration 0095): tenant ids of brands switched on.
      {
        table: 'content.weekly_idea_settings',
        policy: 'weekly_idea_settings_schedule_read',
        roles: ['agency_outbox_relay'],
      },
    ]);
  });

  it.each(['agency_app', 'agency_outbox_relay', 'agency_agent_reader', 'agency_provisioner'])(
    'gives the %s role no superuser, BYPASSRLS, login or table ownership',
    async (roleName) => {
      const facts = await asAdmin(async (client) => {
        const role = await client.query<{
          rolsuper: boolean;
          rolbypassrls: boolean;
          rolcanlogin: boolean;
        }>('SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = $1', [
          roleName,
        ]);
        const owned = await client.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM pg_tables
            WHERE tableowner IN ($1::text, $1::text || '_login') AND schemaname = ANY($2)`,
          [roleName, APPLICATION_SCHEMAS],
        );
        return { role: role.rows[0], owned: owned.rows[0]?.count };
      });
      expect(facts.role).toEqual({ rolsuper: false, rolbypassrls: false, rolcanlogin: false });
      expect(facts.owned).toBe(0);
    },
  );

  // ADR 0028 §5: the reader may read the analytics_read views, the fact tables behind them and
  // the non-secret columns of connections they join, and enter its sealed tenant scope. Nothing
  // else: no writes, no vault, no sync_runs, no anomalies, no core, no other module.
  it('grants agency_agent_reader exactly the read path of ADR 0028 §5, in every schema', async () => {
    expect(await grantsTo('agency_agent_reader')).toEqual([
      'EXECUTE analytics.agent_tenant_id()',
      'EXECUTE analytics.enter_agent_scope(uuid)',
      'SELECT analytics.connections(brand_id, external_account, id, provider, status, synced_through, tenant_id)',
      'SELECT analytics.ga4_daily',
      'SELECT analytics.meta_ads_daily',
      'SELECT analytics.search_console_daily',
      'SELECT analytics.search_console_site_daily',
      'SELECT analytics_read.ga4_daily',
      'SELECT analytics_read.marketing_daily',
      'SELECT analytics_read.meta_ads_daily',
      'SELECT analytics_read.search_console_daily',
      'USAGE SCHEMA analytics',
      'USAGE SCHEMA analytics_read',
    ]);
  });

  it('grants nobody anything on analytics.agent_scopes: only its SECURITY DEFINER functions reach it', async () => {
    const grantees = await asAdmin(async (client) => {
      const result = await client.query<{ grantee: string }>(
        `SELECT DISTINCT a.grantee::regrole::text AS grantee
           FROM pg_class c, aclexplode(c.relacl) a
          WHERE c.oid = 'analytics.agent_scopes'::regclass AND a.grantee <> c.relowner`,
      );
      return result.rows.map((row) => row.grantee);
    });
    expect(grantees).toEqual([]);
  });

  // The relay is also the worker's system role (the sync scheduler and the reminder scan). Its
  // cross-tenant policies are safe only because its grants stop at these columns.
  it('grants the outbox relay exactly its outbox, reminder-scan and scheduler columns', async () => {
    expect(await grantsTo('agency_outbox_relay')).toEqual([
      // Scheduler (migration 0014): which connections are due, and nothing that identifies them.
      'SELECT analytics.connections(id, last_synced_at, status, tenant_id)',
      // Reminder scan (migration 0019): no customer, price or provider.
      'SELECT booking.bookings(id, starts_at, status, tenant_id)',
      // Posting schedule (migration 0059) and channel results schedule (0094): which tenants post
      // by themselves or have an active account, not where.
      'SELECT content.channel_accounts(auto_post_since, status, tenant_id)',
      // Embedding back-fill (migration 0027): which tenants have published items.
      'SELECT content.items(status, tenant_id)',
      // Insights schedule (migration 0085): which tenants have a post out lately.
      'SELECT content.publications(sent_at, status, tenant_id)',
      // Weekly ideas schedule (migration 0095): which tenants have a brand switched on.
      'SELECT content.weekly_idea_settings(enabled, tenant_id)',
      // Outbox delivery (migration 0005): reads events, writes only delivery bookkeeping.
      'SELECT core.outbox_events',
      // Growth scans (migration 0026): which tenants have live trends or approved lessons.
      'SELECT growth.lessons(status, tenant_id)',
      'SELECT growth.trend_signals(state, tenant_id)',
      // Persona re-check (migration 0028): which tenants have confirmed personas.
      'SELECT insight.personas(status, tenant_id)',
      'UPDATE core.outbox_events(attempts, dead_lettered_at, last_error, locked_until, next_attempt_at, published_at)',
      'USAGE SCHEMA analytics',
      'USAGE SCHEMA booking',
      'USAGE SCHEMA content',
      'USAGE SCHEMA core',
      'USAGE SCHEMA growth',
      'USAGE SCHEMA insight',
    ]);
  });

  // ADR 0048: the provisioning path. Column grants keep it from reading invite token hashes,
  // rewriting a user's identity, moving a membership to another tenant or user, changing a
  // budget's currency, or touching anything outside tenancy and the audit chain.
  it('grants agency_provisioner exactly the provisioning columns of ADR 0048, in every schema', async () => {
    expect(await grantsTo('agency_provisioner')).toEqual([
      'DELETE core.memberships',
      'EXECUTE core.current_invitation_token_sha256()',
      'EXECUTE core.current_probe_user_id()',
      'EXECUTE core.current_tenant_id()',
      'EXECUTE core.current_user_id()',
      'INSERT core.audit_chain_heads',
      'INSERT core.audit_events',
      'INSERT core.invitations(created_at, created_by, email, expires_at, id, role, tenant_id, token_sha256, updated_at)',
      'INSERT core.memberships(id, role, tenant_id, user_id)',
      'INSERT core.tenant_budgets(currency, monthly_cap_micros, tenant_id, warning_ratio)',
      'INSERT core.tenants(id, name, slug)',
      'INSERT core.users(display_name, email, id, idp_subject)',
      'SELECT core.audit_chain_heads',
      'SELECT core.invitations(accepted_at, accepted_by, created_at, created_by, email, expires_at, id, revoked_at, role, tenant_id)',
      'SELECT core.memberships(created_at, id, role, tenant_id, user_id)',
      'SELECT core.tenant_budgets(currency, monthly_cap_micros, tenant_id, warning_ratio)',
      'SELECT core.tenants(created_at, id, name, slug, status)',
      'SELECT core.users(display_name, email, id, idp_subject, status)',
      'UPDATE core.audit_chain_heads',
      'UPDATE core.invitations(accepted_at, accepted_by, revoked_at)',
      'UPDATE core.memberships(role)',
      'UPDATE core.tenant_budgets(monthly_cap_micros, warning_ratio)',
      'UPDATE core.tenants(status)',
      'UPDATE core.users(display_name, email, idp_subject, status)',
      'USAGE SCHEMA core',
    ]);
  });

  it('grants agency_app only its own operator flag and nothing on invitations (ADR 0048)', async () => {
    const lines = (await grantsTo('agency_app', ['core'])).filter((line) =>
      /core\.(platform_operators|invitations)\b/.test(line),
    );
    expect(lines).toEqual(['SELECT core.platform_operators(user_id)']);
  });

  // Facts are upserted and deleted with their connection; sync runs are append-only; anomalies
  // are acknowledged, never deleted; credentials are revoked, re-wrapped or removed at offboarding.
  it('grants agency_app the analytics and vault privileges the migrations intend', async () => {
    expect(await grantsTo('agency_app', ['analytics', 'analytics_read', 'vault'])).toEqual([
      'DELETE analytics.connections',
      'DELETE analytics.ga4_daily',
      'DELETE analytics.meta_ads_daily',
      'DELETE analytics.search_console_daily',
      'DELETE analytics.search_console_site_daily',
      'DELETE vault.credentials',
      'EXECUTE analytics.dimensions_digest(text[])',
      'INSERT analytics.anomalies',
      'INSERT analytics.connections',
      'INSERT analytics.ga4_daily',
      'INSERT analytics.meta_ads_daily',
      'INSERT analytics.search_console_daily',
      'INSERT analytics.search_console_site_daily',
      'INSERT analytics.sync_runs',
      'INSERT vault.credentials',
      'SELECT analytics.anomalies',
      'SELECT analytics.connections',
      'SELECT analytics.ga4_daily',
      'SELECT analytics.meta_ads_daily',
      'SELECT analytics.search_console_daily',
      'SELECT analytics.search_console_site_daily',
      'SELECT analytics.sync_runs',
      'SELECT analytics_read.ga4_daily',
      'SELECT analytics_read.marketing_daily',
      'SELECT analytics_read.meta_ads_daily',
      'SELECT analytics_read.search_console_daily',
      'SELECT vault.credentials',
      'UPDATE analytics.anomalies',
      'UPDATE analytics.connections',
      'UPDATE analytics.ga4_daily',
      'UPDATE analytics.meta_ads_daily',
      'UPDATE analytics.search_console_daily',
      'UPDATE analytics.search_console_site_daily',
      'UPDATE vault.credentials',
      'USAGE SCHEMA analytics',
      'USAGE SCHEMA analytics_read',
      'USAGE SCHEMA vault',
    ]);
  });

  // ADR 0028 §4: the API stores a credential, only the worker decrypts. Both connect as
  // agency_app (one tenant at a time, under RLS), so the database boundary is "agency_app and
  // its logins only"; the API/worker split is key custody: the API holds the vault's public keys
  // only, so the ciphertext it can read back is useless to it (proved in platform/vault).
  it('lets no role but agency_app (and its logins) reach vault.credentials or its ciphertext', async () => {
    const roles = await asAdmin(async (client) => {
      const result = await client.query<{ role: string }>(
        `SELECT r.rolname AS role
           FROM pg_roles r
          WHERE NOT r.rolsuper
            AND r.rolname NOT LIKE 'pg\\_%'
            AND (has_schema_privilege(r.oid, 'vault', 'USAGE')
                 OR has_table_privilege(r.oid, 'vault.credentials',
                      'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
                 OR has_column_privilege(r.oid, 'vault.credentials', 'ciphertext', 'SELECT'))
          ORDER BY r.rolname COLLATE "C"`,
      );
      return result.rows.map((row) => row.role);
    });
    expect(roles).toEqual(['agency_app', 'agency_app_login']);
  });

  // The predefined pg_read_all_data / pg_write_all_data roles carry privileges on every table,
  // vault.credentials included. Nobody but a superuser may hold them.
  it('gives no ordinary role the predefined read-all or write-all data roles', async () => {
    const holders = await asAdmin(async (client) => {
      const result = await client.query<{ role: string }>(
        `SELECT r.rolname AS role
           FROM pg_roles r
          WHERE NOT r.rolsuper
            AND r.rolname NOT IN ('pg_read_all_data', 'pg_write_all_data')
            AND (pg_has_role(r.oid, 'pg_read_all_data', 'USAGE')
                 OR pg_has_role(r.oid, 'pg_write_all_data', 'USAGE'))`,
      );
      return result.rows.map((row) => row.role);
    });
    expect(holders).toEqual([]);
  });
});

describe('behavioural guarantees', () => {
  let db: Database;
  let a: SeededTenant;
  let b: SeededTenant;

  beforeAll(async () => {
    db = appDatabase();
    [a, b] = await Promise.all([seedTenantWithMember(), seedTenantWithMember()]);
    // One row per tenant in every tenant-scoped table, inserted as superuser.
    await asAdmin(async (client) => {
      for (const tenant of [a, b]) {
        await client.query(
          `INSERT INTO core.approval_requests (id, tenant_id, kind, subject_type, subject_id, requested_by_type, requested_by_id)
           VALUES ($1, $2, 'content.publish', 'content_item', 'c-1', 'agent', 'content-agent')`,
          [uuidV7Generator.next(), tenant.tenantId],
        );
        await client.query(
          `INSERT INTO core.cost_entries (id, tenant_id, occurred_at, category, provider, quantity, unit, amount_micros, currency)
           VALUES ($1, $2, now(), 'llm', 'anthropic', 1000, 'input_tokens', 3000, 'USD')`,
          [uuidV7Generator.next(), tenant.tenantId],
        );
        await client.query(
          `INSERT INTO core.outbox_events (id, tenant_id, aggregate_type, aggregate_id, event_type, payload, occurred_at)
           VALUES ($1, $2, 'booking', 'b-1', 'booking.created', '{}', now())`,
          [uuidV7Generator.next(), tenant.tenantId],
        );
        const brandId = uuidV7Generator.next();
        const documentId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO brand_brain.brands (id, tenant_id, name) VALUES ($1, $2, 'Brand')`,
          [brandId, tenant.tenantId],
        );
        await client.query(
          `INSERT INTO brand_brain.documents (id, tenant_id, brand_id, kind, title, content_sha256, char_count, chunk_count)
           VALUES ($1, $2, $3, 'note', 'Note', repeat('a', 64), 10, 1)`,
          [documentId, tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO brand_brain.document_chunks (id, tenant_id, brand_id, document_id, ordinal, content)
           VALUES ($1, $2, $3, $4, 0, 'chunk')`,
          [uuidV7Generator.next(), tenant.tenantId, brandId, documentId],
        );
        await client.query(
          `INSERT INTO brand_brain.profiles (id, tenant_id, brand_id, version, profile, created_by_type, created_by_id)
           VALUES ($1, $2, $3, 1, '{}', 'system', 'seed')`,
          [uuidV7Generator.next(), tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO brand_brain.promotions (id, tenant_id, brand_id, name, offer, starts_on, origin, created_by_type, created_by_id, created_at, updated_at)
           VALUES ($1, $2, $3, 'Gift card', 'A 1,000 baht card', '2026-12-06', 'client', 'system', 'seed', now(), now())`,
          [uuidV7Generator.next(), tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO brand_brain.profile_extractions (id, tenant_id, brand_id, requested_by_type, requested_by_id)
           VALUES ($1, $2, $3, 'system', 'seed')`,
          [uuidV7Generator.next(), tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO core.tenant_budgets (tenant_id, monthly_cap_micros, currency) VALUES ($1, 100000000, 'USD')`,
          [tenant.tenantId],
        );
        await client.query(
          `INSERT INTO onboarding.requirement_statuses (tenant_id, brand_id, requirement_key, status, owner, updated_by_type, updated_by_id)
           VALUES ($1, $2, 'media.approved_budget', 'requested', 'client', 'system', 'seed')`,
          [tenant.tenantId, brandId],
        );
        await seedBooking(client, tenant.tenantId, brandId);
        const { credentialId } = await seedAnalytics(client, tenant.tenantId, brandId);
        const accountId = uuidV7Generator.next();
        const contactId = uuidV7Generator.next();
        const dealId = uuidV7Generator.next();
        const proposalId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO pipeline.brand_settings (tenant_id, brand_id, updated_by_type, updated_by_id)
           VALUES ($1, $2, 'system', 'seed')`,
          [tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO pipeline.accounts (id, tenant_id, brand_id, name, source, created_by_type, created_by_id)
           VALUES ($1, $2, $3, 'Account', 'referral', 'system', 'seed')`,
          [accountId, tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO pipeline.contacts (id, tenant_id, brand_id, account_id, full_name, source, created_by_type, created_by_id)
           VALUES ($1, $2, $3, $4, 'Contact', 'referral', 'system', 'seed')`,
          [contactId, tenant.tenantId, brandId, accountId],
        );
        await client.query(
          `INSERT INTO pipeline.deals (id, tenant_id, brand_id, account_id, title, value_minor, currency, stage_changed_at, created_by_type, created_by_id)
           VALUES ($1, $2, $3, $4, 'Deal', 100, 'THB', now(), 'system', 'seed')`,
          [dealId, tenant.tenantId, brandId, accountId],
        );
        await client.query(
          `INSERT INTO pipeline.outreach_drafts (id, tenant_id, brand_id, account_id, contact_id, channel, body, created_by_type, created_by_id)
           VALUES ($1, $2, $3, $4, $5, 'linkedin', 'Hello', 'system', 'seed')`,
          [uuidV7Generator.next(), tenant.tenantId, brandId, accountId, contactId],
        );
        await client.query(
          `INSERT INTO pipeline.proposals (id, tenant_id, brand_id, deal_id, title, currency, subtotal_minor, discount_minor, vat_rate_bp, vat_minor, total_minor, valid_until, body_markdown, created_by_type, created_by_id)
           VALUES ($1, $2, $3, $4, 'Proposal', 'THB', 100, 0, 700, 7, 107, '2030-01-01', 'Body', 'system', 'seed')`,
          [proposalId, tenant.tenantId, brandId, dealId],
        );
        await client.query(
          `INSERT INTO pipeline.proposal_lines (tenant_id, proposal_id, position, description, quantity, unit_price_minor, line_total_minor)
           VALUES ($1, $2, 0, 'Line', 1, 100, 100)`,
          [tenant.tenantId, proposalId],
        );
        const itemId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO content.items (id, tenant_id, brand_id, format, channel, audience, language, title, status, created_by_type, created_by_id)
           VALUES ($1, $2, $3, 'caption', 'instagram', 'b2c', 'th', 'Post', 'draft', 'system', 'seed')`,
          [itemId, tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO content.item_metrics (tenant_id, item_id, reach, engagements, link_clicks, bookings, recorded_by_type, recorded_by_id)
           VALUES ($1, $2, 10, 1, 0, 0, 'system', 'seed')`,
          [tenant.tenantId, itemId],
        );
        await client.query(
          `INSERT INTO content.item_embeddings (tenant_id, brand_id, item_id, source_sha256, status, failure_reason)
           VALUES ($1, $2, $3, repeat('a', 64), 'failed', 'embedding_failed: CONFIG_INVALID')`,
          [tenant.tenantId, brandId, itemId],
        );
        const mediaId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO content.media_assets (id, tenant_id, brand_id, kind, mime_type, byte_size, sha256, width, height, source, origin, created_by_type, created_by_id)
           VALUES ($1, $2, $3, 'image', 'image/jpeg', 10, repeat('a', 64), 1080, 1350, 'upload', 'real', 'system', 'seed')`,
          [mediaId, tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO content.item_media (tenant_id, brand_id, item_id, position, asset_id)
           VALUES ($1, $2, $3, 1, $4)`,
          [tenant.tenantId, brandId, itemId, mediaId],
        );
        await client.query(
          `INSERT INTO content.media_reviews (id, tenant_id, brand_id, item_id, asset_ids, reviewer, sound, passed, fixes, created_by_type, created_by_id)
           VALUES ($1, $2, $3, $4, ARRAY[$5]::uuid[], 'person', 'none', true, '{}', 'system', 'seed')`,
          [uuidV7Generator.next(), tenant.tenantId, brandId, itemId, mediaId],
        );
        await client.query(
          `INSERT INTO content.production_jobs (id, tenant_id, brand_id, item_id, kind, status, requested_by_type, requested_by_id, requested_at)
           VALUES ($1, $2, $3, $4, 'make', 'queued', 'system', 'seed', now())`,
          [uuidV7Generator.next(), tenant.tenantId, brandId, itemId],
        );
        const ideasJobId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO content.production_jobs (id, tenant_id, brand_id, kind, status, requested_by_type, requested_by_id, requested_at)
           VALUES ($1, $2, $3, 'ideas', 'queued', 'system', 'seed', now())`,
          [ideasJobId, tenant.tenantId, brandId],
        );
        const ideaBatchId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO content.idea_batches (id, tenant_id, brand_id, job_id, worked, not_worked, gaps, created_by_type, created_by_id, created_at)
           VALUES ($1, $2, $3, $4, '{}', '{}', ARRAY['no data yet'], 'system', 'seed', now())`,
          [ideaBatchId, tenant.tenantId, brandId, ideasJobId],
        );
        await client.query(
          `INSERT INTO content.ideas (id, tenant_id, brand_id, batch_id, position, customer_group, audience, title, hook, reason, brief, sources)
           VALUES ($1, $2, $3, $4, 1, 'Everyone', 'b2c', 'Idea', 'Hook', 'Why', 'What', '{}')`,
          [uuidV7Generator.next(), tenant.tenantId, brandId, ideaBatchId],
        );
        await client.query(
          `INSERT INTO content.production_helpers (id, tenant_id, name, token_sha256, created_by, created_at, updated_at)
           VALUES ($1, $2, 'Mac', sha256(convert_to($4, 'UTF8')), $3, now(), now())`,
          [uuidV7Generator.next(), tenant.tenantId, tenant.userId, `key of ${tenant.tenantId}`],
        );
        await client.query(
          `INSERT INTO content.workshop_files (id, tenant_id, brand_id, path, byte_size, sha256, saved_by_type, saved_by_id)
           VALUES ($1, $2, $3, 'STANDARD.md', 10, repeat('a', 64), 'system', 'seed')`,
          [uuidV7Generator.next(), tenant.tenantId, brandId],
        );
        const channelAccountId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO content.channel_accounts (id, tenant_id, brand_id, channel, external_id, display_name, credential_id, auto_post_since, created_by_type, created_by_id)
           VALUES ($1, $2, $3, 'facebook', '100', 'Page', $4, now(), 'system', 'seed')`,
          [channelAccountId, tenant.tenantId, brandId, credentialId],
        );
        await client.query(
          `INSERT INTO content.publications (id, tenant_id, brand_id, item_id, account_id, planned_at)
           VALUES ($1, $2, $3, $4, $5, now())`,
          [uuidV7Generator.next(), tenant.tenantId, brandId, itemId, channelAccountId],
        );
        await client.query(
          `INSERT INTO content.channel_weeks (id, tenant_id, brand_id, account_id, external_id, week_start, followers, collected_at)
           VALUES ($1, $2, $3, $4, '100', '2026-12-21', 785, now())`,
          [uuidV7Generator.next(), tenant.tenantId, brandId, channelAccountId],
        );
        await client.query(
          `INSERT INTO content.channel_posts (id, tenant_id, brand_id, account_id, external_id, post_external_id, kind, posted_at)
           VALUES ($1, $2, $3, $4, '100', '100_9', 'post', now())`,
          [uuidV7Generator.next(), tenant.tenantId, brandId, channelAccountId],
        );
        await client.query(
          `INSERT INTO content.weekly_idea_settings (tenant_id, brand_id, enabled, changed_by_id, changed_at)
           VALUES ($1, $2, true, 'u', now())`,
          [tenant.tenantId, brandId],
        );
        const topicId = uuidV7Generator.next();
        const questionId = uuidV7Generator.next();
        const gapDocumentId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO feedback.gap_topics (id, tenant_id, brand_id, name, status, created_by_type, created_by_id)
           VALUES ($1, $2, $3, 'Parking', 'drafting', 'system', 'seed')`,
          [topicId, tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO feedback.questions (id, tenant_id, brand_id, channel, text, occurred_at, topic_id, recorded_by_type, recorded_by_id)
           VALUES ($1, $2, $3, 'line', 'Where can I park?', now(), $4, 'system', 'seed')`,
          [questionId, tenant.tenantId, brandId, topicId],
        );
        await client.query(
          `INSERT INTO feedback.gap_documents (id, tenant_id, brand_id, topic_id, title, kind, body, status, created_by_type, created_by_id)
           VALUES ($1, $2, $3, $4, 'Parking', 'faq', 'Floor B1', 'draft', 'system', 'seed')`,
          [gapDocumentId, tenant.tenantId, brandId, topicId],
        );
        await client.query(
          `INSERT INTO feedback.gap_document_sources (tenant_id, document_id, question_id) VALUES ($1, $2, $3)`,
          [tenant.tenantId, gapDocumentId, questionId],
        );
        const reviewId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO core.approval_requests (id, tenant_id, kind, subject_type, subject_id, requested_by_type, requested_by_id)
           VALUES ($1, $2, 'content.review', 'content_item', $3, 'agent', 'seed')`,
          [reviewId, tenant.tenantId, itemId],
        );
        await client.query(
          `INSERT INTO content.item_reviews (id, tenant_id, brand_id, item_id, round, submitted_at, findings, missing_disclaimers)
           VALUES ($1, $2, $3, $4, 1, now(), 0, 0)`,
          [reviewId, tenant.tenantId, brandId, itemId],
        );
        await client.query(
          `INSERT INTO growth.settings (tenant_id, brand_id, updated_by_type, updated_by_id)
           VALUES ($1, $2, 'system', 'seed')`,
          [tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO growth.inspiration_keys (id, tenant_id, brand_id, label, token_sha256, created_by, created_at)
           VALUES ($1, $2, $3, 'Grok Bot', sha256(convert_to($5, 'UTF8')), $4, now())`,
          [
            uuidV7Generator.next(),
            tenant.tenantId,
            brandId,
            tenant.userId,
            `inbox key of ${tenant.tenantId}`,
          ],
        );
        await client.query(
          `INSERT INTO content.instagram_post_reads (id, tenant_id, brand_id, shortcode, account_name, requested_by_type, requested_by_id, requested_at)
           VALUES ($1, $2, $3, 'AAAAA', 'someone', 'system', 'seed', now())`,
          [uuidV7Generator.next(), tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO growth.inbox_questions (id, tenant_id, brand_id, question, asked_by_type, asked_by_id, asked_at)
           VALUES ($1, $2, $3, 'ชอบทรงไหน', 'system', 'seed', now())`,
          [uuidV7Generator.next(), tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO growth.inspiration_links (id, tenant_id, brand_id, url, url_key, host, platform, added_via, added_by_type, added_by_id)
           VALUES ($1, $2, $3, 'https://www.instagram.com/p/AAA/', 'instagram.com/p/aaa', 'www.instagram.com', 'instagram', 'page', 'system', 'seed')`,
          [uuidV7Generator.next(), tenant.tenantId, brandId],
        );
        const signalId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO growth.trend_signals (id, tenant_id, brand_id, source_type, topic, topic_key, summary, state, momentum, peak_momentum, state_changed_at, first_observed_on, last_observed_on, created_by_type, created_by_id)
           VALUES ($1, $2, $3, 'search_console_rising', 'Topic', 'topic', 'Summary', 'rising', 50, 50, now(), '2026-12-01', '2026-12-01', 'system', 'seed')`,
          [signalId, tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO growth.trend_observations (id, tenant_id, signal_id, observed_on, metric_text, recorded_by_type, recorded_by_id)
           VALUES ($1, $2, $3, '2026-12-01', 'metric', 'system', 'seed')`,
          [uuidV7Generator.next(), tenant.tenantId, signalId],
        );
        await client.query(
          `INSERT INTO growth.trend_state_changes (id, tenant_id, signal_id, to_state, momentum, changed_at)
           VALUES ($1, $2, $3, 'rising', 50, now())`,
          [uuidV7Generator.next(), tenant.tenantId, signalId],
        );
        await client.query(
          `INSERT INTO growth.lessons (id, tenant_id, brand_id, statement, area, metric, direction, scope_format, evidence, evidence_from, evidence_to, evaluation, status, created_by_type, created_by_id)
           VALUES ($1, $2, $3, 'Lesson', 'hook', 'leads_per_item', 'higher', 'caption', '{}', '2026-11-01', '2026-11-30', '{}', 'rejected', 'system', 'seed')`,
          [uuidV7Generator.next(), tenant.tenantId, brandId],
        );
        const evidenceId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO insight.evidence (id, tenant_id, brand_id, source_type, method, dataset, excerpt, observed_on, recorded_by_type, recorded_by_id)
           VALUES ($1, $2, $3, 'search_console', 'first_party', 'Search Console 90 days', 'Price queries lead', '2026-12-01', 'system', 'seed')`,
          [evidenceId, tenant.tenantId, brandId],
        );
        const findingId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO insight.findings (id, tenant_id, brand_id, kind, statement, created_by_type, created_by_id)
           VALUES ($1, $2, $3, 'desire', 'Wants clear prices', 'system', 'seed')`,
          [findingId, tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO insight.finding_evidence (tenant_id, finding_id, evidence_id) VALUES ($1, $2, $3)`,
          [tenant.tenantId, findingId, evidenceId],
        );
        const personaId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO insight.personas (id, tenant_id, brand_id, name, audience, description, lead_goal, cta, status, created_by_type, created_by_id)
           VALUES ($1, $2, $3, 'Busy professional', 'b2c', 'Works long hours', 'booking_request', 'Book a session', 'draft', 'system', 'seed')`,
          [personaId, tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO insight.persona_findings (tenant_id, persona_id, finding_id) VALUES ($1, $2, $3)`,
          [tenant.tenantId, personaId, findingId],
        );
        const plannerExportId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO insight.planner_exports (id, tenant_id, brand_id, label, exported_on, period_from, period_to, locations, language, row_count, status, requested_by_type, requested_by_id, decided_by, decided_at)
           VALUES ($1, $2, $3, 'Seed keywords', '2026-12-01', '2025-12-01', '2026-11-30', 'Thailand', 'Thai', 1, 'rejected', 'system', 'seed', $4, now())`,
          [plannerExportId, tenant.tenantId, brandId, tenant.userId],
        );
        await client.query(
          `INSERT INTO insight.planner_export_rows (tenant_id, export_id, query, shown, volume_min, volume_max)
           VALUES ($1, $2, 'sound bath', '1K – 10K', 1000, 10000)`,
          [tenant.tenantId, plannerExportId],
        );
        await seedWeb(client, tenant.tenantId, brandId, { evidenceId, personaId, itemId });
        await seedLocalSearch(client, tenant.tenantId, brandId, itemId);
        await seedReporting(client, tenant.tenantId, brandId);
        await client.query(
          `INSERT INTO media.guardrails (tenant_id, brand_id, max_change_bp, proposal_validity_days, allowed_campaign_ids)
           VALUES ($1, $2, 3000, 7, '{120000000001}')`,
          [tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO media.spend_caps (tenant_id, brand_id, currency, daily_cap_minor, monthly_cap_minor)
           VALUES ($1, $2, 'THB', 500000, 15000000)`,
          [tenant.tenantId, brandId],
        );
        const budgetProposalId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO media.budget_proposals (id, tenant_id, brand_id, status, window_days, window_from, window_to, performance_snapshot, projections, rationale, created_by_type, created_by_id)
           VALUES ($1, $2, $3, 'draft', 7, '2026-11-24', '2026-11-30', '{}', '[]', 'Shift budget', 'system', 'seed')`,
          [budgetProposalId, tenant.tenantId, brandId],
        );
        await client.query(
          `INSERT INTO media.budget_proposal_changes (tenant_id, proposal_id, position, campaign_id, campaign_name, currency, current_daily_budget_minor, proposed_daily_budget_minor, delta_minor, change_bp)
           VALUES ($1, $2, 0, '120000000001', 'Leads', 'THB', 100000, 120000, 20000, 2000)`,
          [tenant.tenantId, budgetProposalId],
        );
      }
    });
  });

  afterAll(async () => {
    await db.destroy();
  });

  const TENANT_TABLES = [
    'analytics.anomalies',
    'analytics.connections',
    'analytics.ga4_daily',
    'analytics.meta_ads_daily',
    'analytics.search_console_daily',
    'analytics.search_console_site_daily',
    'analytics.sync_runs',
    'booking.areas',
    'booking.bookings',
    'booking.customers',
    'booking.provider_services',
    'booking.providers',
    'booking.reminders',
    'booking.services',
    'booking.settings',
    'booking.time_off',
    'booking.weekly_hours',
    'brand_brain.brands',
    'brand_brain.document_chunks',
    'brand_brain.documents',
    'brand_brain.profile_extractions',
    'brand_brain.profiles',
    'brand_brain.promotions',
    'content.channel_accounts',
    'content.channel_posts',
    'content.channel_weeks',
    'content.idea_batches',
    'content.ideas',
    'content.instagram_post_reads',
    'content.item_embeddings',
    'content.item_media',
    'content.item_metrics',
    'content.item_reviews',
    'content.items',
    'content.media_assets',
    'content.media_reviews',
    'content.production_helpers',
    'content.production_jobs',
    'content.publications',
    'content.weekly_idea_settings',
    'content.workshop_files',
    'core.approval_requests',
    'core.cost_entries',
    'core.outbox_events',
    'core.tenant_budgets',
    'feedback.gap_document_sources',
    'feedback.gap_documents',
    'feedback.gap_topics',
    'feedback.questions',
    'growth.inbox_questions',
    'growth.inspiration_keys',
    'growth.inspiration_links',
    'growth.lessons',
    'growth.settings',
    'growth.trend_observations',
    'growth.trend_signals',
    'growth.trend_state_changes',
    'insight.evidence',
    'insight.finding_evidence',
    'insight.findings',
    'insight.persona_findings',
    'insight.personas',
    'insight.planner_export_rows',
    'insight.planner_exports',
    'local_search.area_pages',
    'local_search.geo_fact_checks',
    'local_search.locations',
    'local_search.performance_periods',
    'local_search.rating_snapshots',
    'local_search.review_replies',
    'local_search.review_requests',
    'local_search.reviews',
    'local_search.search_terms',
    'media.budget_proposal_changes',
    'media.budget_proposals',
    'media.guardrails',
    'media.spend_caps',
    'onboarding.requirement_statuses',
    'pipeline.accounts',
    'pipeline.brand_settings',
    'pipeline.contacts',
    'pipeline.deals',
    'pipeline.outreach_drafts',
    'pipeline.proposal_lines',
    'pipeline.proposals',
    'reporting.baseline_metrics',
    'reporting.baselines',
    'reporting.metric_observations',
    'vault.credentials',
    'web.client_reads',
    'web.client_statements',
    'web.competitor_gaps',
    'web.competitors',
    'web.content_opportunities',
    'web.design_checks',
    'web.geo_baselines',
    'web.geo_observations',
    'web.geo_questions',
    'web.keywords',
    'web.launch_briefs',
    'web.launch_projects',
    'web.launch_stage_changes',
    'web.opportunity_evidence',
    'web.opportunity_keywords',
    'web.opportunity_personas',
    'web.performance_runs',
    'web.research_dossiers',
    'web.research_programs',
    'web.research_scopes',
    'web.shown_designs',
  ] as const;

  it.each(TENANT_TABLES)('%s: a tenant sees only its own rows', async (table) => {
    const tenantIds = await withAccessScope(db, { tenantId: a.tenantId }, async (trx) => {
      const result = await sql<{
        tenant_id: string;
      }>`SELECT tenant_id FROM ${sql.table(table)}`.execute(trx);
      return [...new Set(result.rows.map((row) => row.tenant_id))];
    });
    expect(tenantIds).toEqual([a.tenantId]);
  });

  it.each([
    ...TENANT_TABLES,
    'core.tenants',
    'core.users',
    'core.memberships',
    'core.audit_events',
    'core.platform_operators',
  ])('%s: no rows are visible without an access scope', async (table) => {
    const count = await withAccessScope(db, {}, async (trx) => {
      const result = await sql<{
        count: number;
      }>`SELECT count(*)::int AS count FROM ${sql.table(table)}`.execute(trx);
      return result.rows[0]?.count;
    });
    expect(count).toBe(0);
  });

  it.each(TENANT_TABLES)('%s: cannot write rows for another tenant', async (table) => {
    const attempt = withAccessScope(db, { tenantId: a.tenantId }, async (trx) => {
      await sql`UPDATE ${sql.table(table)} SET tenant_id = ${b.tenantId} WHERE tenant_id = ${a.tenantId}`.execute(
        trx,
      );
    });
    await expect(attempt).rejects.toThrow(/row-level security|permission denied/);
  });

  it.each(['brand_brain.documents', 'brand_brain.document_chunks'])(
    '%s: erasure cannot reach another tenant',
    async (table) => {
      const deleted = await withAccessScope(db, { tenantId: a.tenantId }, async (trx) => {
        const result =
          await sql`DELETE FROM ${sql.table(table)} WHERE tenant_id = ${b.tenantId}`.execute(trx);
        return result.numAffectedRows;
      });
      expect(deleted).toBe(0n);
      const remaining = await withAccessScope(db, { tenantId: b.tenantId }, async (trx) => {
        const result = await sql<{
          count: number;
        }>`SELECT count(*)::int AS count FROM ${sql.table(table)}`.execute(trx);
        return result.rows[0]?.count;
      });
      expect(remaining).toBeGreaterThan(0);
    },
  );

  it('rejects inserting into another tenant via WITH CHECK', async () => {
    const attempt = withAccessScope(db, { tenantId: a.tenantId }, (trx) =>
      trx
        .insertInto('core.cost_entries')
        .values({
          id: uuidV7Generator.next(),
          tenant_id: b.tenantId,
          occurred_at: new Date(),
          category: 'llm',
          provider: 'anthropic',
          quantity: 1,
          unit: 'output_tokens',
          amount_micros: 1,
          currency: 'USD',
        })
        .execute(),
    );
    await expect(attempt).rejects.toThrow(/row-level security/);
  });

  it('sees only the current tenant and its members', async () => {
    const visible = await withAccessScope(db, { tenantId: a.tenantId }, async (trx) => ({
      tenants: await trx.selectFrom('core.tenants').select('id').execute(),
      users: await trx.selectFrom('core.users').select('id').execute(),
      memberships: await trx.selectFrom('core.memberships').select('tenant_id').execute(),
    }));
    expect(visible.tenants).toEqual([{ id: a.tenantId }]);
    expect(visible.users).toEqual([{ id: a.userId }]);
    expect(visible.memberships).toEqual([{ tenant_id: a.tenantId }]);
  });

  // Migration 0072: the waiting route finds the one helper whose key hash it presents, outside
  // any tenant, and nothing else; a malformed or missing hash finds nothing.
  it('shows a production helper outside a tenant only to the transaction holding its key hash', async () => {
    const hashOf = async (tenantId: TenantId) =>
      asAdmin(async (client) => {
        const result = await client.query<{ hash: string }>(
          `SELECT encode(token_sha256, 'hex') AS hash FROM content.production_helpers
            WHERE tenant_id = $1`,
          [tenantId],
        );
        return result.rows[0]?.hash ?? '';
      });
    const visibleWith = (hash: string) =>
      withAccessScope(db, {}, async (trx) => {
        await sql`SELECT set_config('app.production_helper_token_sha256', ${hash}, true)`.execute(
          trx,
        );
        const result = await sql<{
          tenant_id: string;
        }>`SELECT tenant_id FROM content.production_helpers`.execute(trx);
        return result.rows.map((row) => row.tenant_id);
      });
    const hash = await hashOf(b.tenantId);
    expect(await visibleWith(hash)).toEqual([b.tenantId]);
    expect(await visibleWith(hash.toUpperCase())).toEqual([]);
    expect(await visibleWith(`${hash}00`)).toEqual([]);
    expect(await visibleWith('')).toEqual([]);
    // Seeing it is all: the key never lets a transaction change it.
    const updated = await withAccessScope(db, {}, async (trx) => {
      await sql`SELECT set_config('app.production_helper_token_sha256', ${hash}, true)`.execute(
        trx,
      );
      const result = await sql`UPDATE content.production_helpers SET revoked_at = now()`.execute(
        trx,
      );
      return result.numAffectedRows;
    });
    expect(updated).toBe(0n);
  });

  it('lets a signed-in user resolve themselves by IdP subject only', async () => {
    const found = await withAccessScope(db, { idpSubject: a.idpSubject }, (trx) =>
      trx.selectFrom('core.users').select('id').execute(),
    );
    expect(found).toEqual([{ id: a.userId }]);
  });

  it('lets a user list their own memberships and tenants across tenants', async () => {
    const own = await withAccessScope(db, { userId: a.userId }, async (trx) => ({
      memberships: await trx.selectFrom('core.memberships').select('tenant_id').execute(),
      tenants: await trx.selectFrom('core.tenants').select('id').execute(),
    }));
    expect(own.memberships).toEqual([{ tenant_id: a.tenantId }]);
    expect(own.tenants).toEqual([{ id: a.tenantId }]);
  });

  it('fails closed on a malformed tenant setting', async () => {
    const attempt = db.transaction().execute(async (trx) => {
      await sql`SELECT set_config('app.tenant_id', 'not-a-uuid', true)`.execute(trx);
      await sql`SELECT count(*) FROM core.cost_entries`.execute(trx);
    });
    await expect(attempt).rejects.toThrow(/invalid input syntax for type uuid/);
  });

  it('does not leak the scope to the next transaction on the same pooled connection', async () => {
    const single = appDatabase();
    try {
      await withAccessScope(single, { tenantId: a.tenantId }, () => Promise.resolve());
      const leaked = await sql<{
        tenant: string | null;
      }>`SELECT core.current_tenant_id() AS tenant`.execute(single);
      expect(leaked.rows[0]?.tenant).toBeNull();
    } finally {
      await single.destroy();
    }
  });

  it.each([
    ["INSERT INTO core.tenants (id, slug, name) VALUES (gen_random_uuid(), 'x-tenant', 'X')"],
    ["UPDATE core.users SET display_name = 'x'"],
    ['DELETE FROM core.memberships'],
    ['DELETE FROM core.cost_entries'],
    // Erasure covers documents only (migration 0011); brands and profiles are offboarding.
    ['DELETE FROM brand_brain.brands'],
    ['DELETE FROM brand_brain.profiles'],
    ['DELETE FROM brand_brain.profile_extractions'],
    // Requirement statuses change; they are never deleted (migration 0018).
    ['DELETE FROM onboarding.requirement_statuses'],
    // Bookings are cancelled and catalogue rows deactivated, never deleted (migration 0019).
    ['DELETE FROM booking.bookings'],
    ['DELETE FROM booking.customers'],
    ['DELETE FROM booking.services'],
    ['DELETE FROM booking.reminders'],
    ['UPDATE booking.reminders SET kind = kind'],
    // Pipeline records are history; erasing personal data is the paused PDPA work (migration 0021).
    ['DELETE FROM pipeline.accounts'],
    ['DELETE FROM pipeline.contacts'],
    ['DELETE FROM pipeline.deals'],
    ['DELETE FROM pipeline.outreach_drafts'],
    ['DELETE FROM pipeline.proposals'],
    ['DELETE FROM pipeline.proposal_lines'],
    ["UPDATE pipeline.proposal_lines SET description = 'x'"],
    // Content is archived, never deleted (migration 0022).
    ['DELETE FROM content.items'],
    ['DELETE FROM content.item_metrics'],
    // Vectors are replaced in place and go with their item (migration 0027).
    ['DELETE FROM content.item_embeddings'],
    // Topics are dismissed and drafts discarded, never deleted; questions wait for the paused
    // PDPA retention work (migration 0023). Citations are added or removed, never changed.
    ['DELETE FROM feedback.questions'],
    ['DELETE FROM feedback.gap_topics'],
    ['DELETE FROM feedback.gap_documents'],
    ['UPDATE feedback.gap_document_sources SET question_id = question_id'],
    ['DELETE FROM content.item_reviews'],
    // A file is never deleted or swapped; a post's files are replaced, never updated (0058).
    ['DELETE FROM content.media_assets'],
    ["UPDATE content.media_assets SET sha256 = repeat('b', 64)"],
    ['UPDATE content.item_media SET position = 2'],
    // A changed workshop file is a new row (0069).
    ["UPDATE content.workshop_files SET sha256 = repeat('b', 64)"],
    // A helper key is revoked, never deleted; its name, owner and hash never change (0072).
    ['DELETE FROM content.production_helpers'],
    ["UPDATE content.production_helpers SET name = 'x'"],
    ["UPDATE content.production_helpers SET token_sha256 = sha256('x')"],
    ['UPDATE content.production_helpers SET tenant_id = tenant_id'],
    // What was posted stays on record, for the item, account and time it was made for (0059).
    ['DELETE FROM content.channel_accounts'],
    ['DELETE FROM content.publications'],
    ['DELETE FROM content.channel_weeks'],
    ['DELETE FROM content.channel_posts'],
    ['DELETE FROM content.instagram_post_reads'],
    ["UPDATE content.instagram_post_reads SET shortcode = 'BBBBB'"],
    ['DELETE FROM content.weekly_idea_settings'],
    ['UPDATE content.publications SET planned_at = now()'],
    ['UPDATE content.publications SET item_id = item_id'],
    // Signals are dismissed and lessons retired, never deleted; history is append-only (0026).
    ['DELETE FROM growth.trend_signals'],
    ['DELETE FROM growth.inspiration_links'],
    ['DELETE FROM growth.inspiration_keys'],
    // What a key may do is fixed when it is made; a question's words and its history stay (0096).
    ['UPDATE growth.inspiration_keys SET answers_questions = true'],
    ['DELETE FROM growth.inbox_questions'],
    ["UPDATE growth.inbox_questions SET question = 'x'"],
    ['DELETE FROM growth.trend_observations'],
    ['DELETE FROM growth.lessons'],
    ['DELETE FROM growth.settings'],
    ['UPDATE growth.trend_state_changes SET momentum = 1'],
    // Evidence, findings and their links are written once; personas are retired (0028).
    ["UPDATE insight.evidence SET excerpt = 'x'"],
    ['DELETE FROM insight.evidence'],
    ["UPDATE insight.findings SET statement = 'x'"],
    ['DELETE FROM insight.findings'],
    ['DELETE FROM insight.finding_evidence'],
    ['DELETE FROM insight.persona_findings'],
    ['DELETE FROM insight.personas'],
    // Keyword Planner exports are decided, never deleted; their rows never change (0050).
    ['DELETE FROM insight.planner_exports'],
    ['DELETE FROM insight.planner_export_rows'],
    ["UPDATE insight.planner_export_rows SET shown = 'x'"],
    // Web launches (migration 0031): no DELETE anywhere; research artefacts are append-only.
    ['DELETE FROM web.launch_projects'],
    ['DELETE FROM web.keywords'],
    ['DELETE FROM web.content_opportunities'],
    ['DELETE FROM web.performance_runs'],
    ["UPDATE web.launch_briefs SET goals = '{x}'"],
    ["UPDATE web.competitors SET name = 'x'"],
    ['DELETE FROM web.geo_observations'],
    ['DELETE FROM web.research_dossiers'],
    // Brand research programs (migration 0032): a program is never deleted, a scope never changes.
    ['DELETE FROM web.research_programs'],
    ["UPDATE web.research_scopes SET goals = '{x}'"],
    ['DELETE FROM web.research_scopes'],
    // The client read (migration 0092): written once; only an erasure takes a statement's words.
    ['DELETE FROM web.client_statements'],
    ["UPDATE web.client_statements SET voice = 'client'"],
    ["UPDATE web.client_reads SET summary = 'x'"],
    ['DELETE FROM web.client_reads'],
    ["UPDATE web.design_checks SET outcome = 'ready'"],
    ['DELETE FROM web.design_checks'],
    ["UPDATE web.shown_designs SET look = 'x'"],
    ['DELETE FROM web.shown_designs'],
    // Local Search (migration 0048): no DELETE anywhere; snapshots and area pages are written
    // once; a review's imported content never changes, only its escalation.
    ['DELETE FROM local_search.locations'],
    ['DELETE FROM local_search.rating_snapshots'],
    ['DELETE FROM local_search.reviews'],
    ['DELETE FROM local_search.review_replies'],
    ['DELETE FROM local_search.review_requests'],
    ['DELETE FROM local_search.area_pages'],
    ['DELETE FROM local_search.geo_fact_checks'],
    ['DELETE FROM local_search.performance_periods'],
    ['DELETE FROM local_search.search_terms'],
    ['UPDATE local_search.rating_snapshots SET review_count = 1'],
    ["UPDATE local_search.area_pages SET area = 'x'"],
    ["UPDATE local_search.reviews SET body = 'x'"],
    ['UPDATE local_search.reviews SET rating = 5'],
    ["UPDATE local_search.reviews SET external_hash = repeat('b', 64)"],
    // The kill switch and its history stay with the brand; a draft's changes are replaced as a
    // set, never updated (migration 0024).
    ['DELETE FROM media.guardrails'],
    ["UPDATE media.budget_proposal_changes SET campaign_name = 'x'"],
    // Provisioning (migration 0049) is the provisioner role's path, never the application's.
    ['SELECT count(*) FROM core.invitations'],
    ['SELECT granted_by FROM core.platform_operators'],
    ['INSERT INTO core.platform_operators (user_id) VALUES (gen_random_uuid())'],
    ['DELETE FROM core.platform_operators'],
    ['UPDATE core.tenant_budgets SET monthly_cap_micros = 1'],
    ["UPDATE core.tenants SET status = 'suspended'"],
  ])('denies the application role privileges it was never granted: %s', async (statement) => {
    const attempt = withAccessScope(db, { tenantId: a.tenantId }, async (trx) => {
      await sql.raw(statement).execute(trx);
    });
    await expect(attempt).rejects.toThrow(/permission denied/);
  });
});

describe('outbox relay role', () => {
  let relay: Database;
  let a: SeededTenant;
  let b: SeededTenant;
  const ids = { a: uuidV7Generator.next(), b: uuidV7Generator.next() };

  beforeAll(async () => {
    relay = databaseAs(postgres().relayUrl, 'relay-tests');
    [a, b] = await Promise.all([seedTenantWithMember(), seedTenantWithMember()]);
    await asAdmin(async (client) => {
      for (const [id, tenant] of [
        [ids.a, a],
        [ids.b, b],
      ] as const) {
        await client.query(
          `INSERT INTO core.outbox_events (id, tenant_id, aggregate_type, aggregate_id, event_type, payload, occurred_at)
           VALUES ($1, $2, 'booking', 'b-1', 'booking.created', '{}', now())`,
          [id, tenant.tenantId],
        );
      }
    });
  });

  afterAll(async () => {
    await relay.destroy();
  });

  it('reads pending events of every tenant', async () => {
    const seen = await relay
      .selectFrom('core.outbox_events')
      .select('id')
      .where('id', 'in', [ids.a, ids.b])
      .execute();
    expect(seen.map((row) => row.id).sort()).toEqual([ids.a, ids.b].sort());
  });

  it('may update delivery bookkeeping columns', async () => {
    const result = await relay
      .updateTable('core.outbox_events')
      .set({ attempts: '1', last_error: 'timeout' })
      .where('id', '=', ids.a)
      .executeTakeFirst();
    expect(result.numUpdatedRows).toBe(1n);
  });

  it.each([
    ['UPDATE core.outbox_events SET payload = \'{"forged":true}\''],
    ['UPDATE core.outbox_events SET tenant_id = gen_random_uuid()'],
    ['DELETE FROM core.outbox_events'],
    [
      "INSERT INTO core.outbox_events (id, tenant_id, aggregate_type, aggregate_id, event_type, payload, occurred_at) VALUES (gen_random_uuid(), gen_random_uuid(), 'x', 'x', 'x.y', '{}', now())",
    ],
    ['SELECT count(*) FROM core.tenants'],
    ['SELECT count(*) FROM core.users'],
    ['SELECT count(*) FROM core.audit_events'],
  ])('is denied: %s', async (statement) => {
    await expect(sql.raw(statement).execute(relay)).rejects.toThrow(/permission denied/);
  });
});

/**
 * The provisioning role (migration 0049, ADR 0048). It reads the tenant list, budgets and users
 * across tenants by design; every write is tied to the tenant its transaction declares, and the
 * only invitation it can find outside a tenant scope is the one whose token hash it presents.
 */
describe('provisioner role', () => {
  let provisioner: Database;
  let a: SeededTenant;
  let b: SeededTenant;
  const invitations = { a: uuidV7Generator.next(), b: uuidV7Generator.next() };
  const tokenHash = { a: 'a1'.repeat(32), b: 'b2'.repeat(32) };

  /** A provisioner transaction with the given scope, plus an optional presented token hash. */
  function asProvisioner<T>(
    scope: { readonly tenantId?: TenantId; readonly tokenSha256?: string },
    work: (trx: ScopedTransaction) => Promise<T>,
  ): Promise<T> {
    return withAccessScope(
      provisioner,
      { ...(scope.tenantId && { tenantId: scope.tenantId }) },
      async (trx) => {
        await sql`SELECT set_config('app.invitation_token_sha256', ${scope.tokenSha256 ?? ''}, true)`.execute(
          trx,
        );
        return work(trx);
      },
    );
  }

  beforeAll(async () => {
    provisioner = databaseAs(postgres().provisionerUrl, 'provisioner-tests');
    [a, b] = await Promise.all([seedTenantWithMember(), seedTenantWithMember()]);
    await asAdmin(async (client) => {
      for (const [key, tenant] of [
        ['a', a],
        ['b', b],
      ] as const) {
        await client.query(
          `INSERT INTO core.invitations (id, tenant_id, email, role, token_sha256, expires_at, created_by)
           VALUES ($1, $2, $3, 'client_viewer', decode($4, 'hex'), now() + interval '72 hours', $5)`,
          [
            invitations[key],
            tenant.tenantId,
            `invitee-${key}@example.com`,
            tokenHash[key],
            tenant.userId,
          ],
        );
        await client.query(
          `INSERT INTO core.tenant_budgets (tenant_id, monthly_cap_micros, currency) VALUES ($1, 5000000, 'USD')`,
          [tenant.tenantId],
        );
      }
    });
  });

  afterAll(async () => {
    await provisioner.destroy();
  });

  it('lists every tenant and budget, which operators manage', async () => {
    const seen = await asProvisioner({}, async (trx) => ({
      tenants: await trx
        .selectFrom('core.tenants')
        .select('id')
        .where('id', 'in', [a.tenantId, b.tenantId])
        .execute(),
      budgets: await trx
        .selectFrom('core.tenant_budgets')
        .select('tenant_id')
        .where('tenant_id', 'in', [a.tenantId, b.tenantId])
        .execute(),
    }));
    expect(seen.tenants).toHaveLength(2);
    expect(seen.budgets).toHaveLength(2);
  });

  it("creates a tenant only in that tenant's own scope", async () => {
    const id = uuidV7Generator.next<'TenantId'>();
    const slug = `prov-${id.slice(-12)}`;
    await expect(
      asProvisioner({ tenantId: a.tenantId }, (trx) =>
        trx.insertInto('core.tenants').values({ id, slug, name: 'Wrong scope' }).execute(),
      ),
    ).rejects.toThrow(/row-level security/);
    await asProvisioner({ tenantId: id }, (trx) =>
      trx.insertInto('core.tenants').values({ id, slug, name: 'New client' }).execute(),
    );
    const created = await asProvisioner({}, (trx) =>
      trx.selectFrom('core.tenants').select('status').where('id', '=', id).executeTakeFirst(),
    );
    expect(created).toEqual({ status: 'active' });
  });

  it("changes a tenant's status only within its scope", async () => {
    const result = await asProvisioner({ tenantId: a.tenantId }, (trx) =>
      trx
        .updateTable('core.tenants')
        .set({ status: 'active' })
        .where('id', '=', b.tenantId)
        .executeTakeFirst(),
    );
    expect(result.numUpdatedRows).toBe(0n);
  });

  it('sees and changes memberships of the scoped tenant only', async () => {
    const visible = await asProvisioner({ tenantId: a.tenantId }, (trx) =>
      trx.selectFrom('core.memberships').select('tenant_id').execute(),
    );
    expect(visible).toEqual([{ tenant_id: a.tenantId }]);
    await expect(
      asProvisioner({ tenantId: a.tenantId }, (trx) =>
        trx
          .insertInto('core.memberships')
          .values({
            id: uuidV7Generator.next(),
            tenant_id: b.tenantId,
            user_id: a.userId,
            role: 'client_viewer',
          })
          .execute(),
      ),
    ).rejects.toThrow(/row-level security/);
    const removed = await asProvisioner({ tenantId: a.tenantId }, (trx) =>
      trx.deleteFrom('core.memberships').where('tenant_id', '=', b.tenantId).executeTakeFirst(),
    );
    expect(removed.numDeletedRows).toBe(0n);
  });

  // Deleting an account (migration 0077, ADR 0072): a row may become a tombstone and nothing else,
  // and only for a member of the workspace the unit of work acts for.
  describe('anonymising a person', () => {
    const tombstone = (id: string) => ({
      idp_subject: `deleted:${id}`,
      email: `deleted-${id}@deleted.invalid`,
      display_name: 'ผู้ใช้ที่ถูกลบ',
      status: 'deleted',
    });
    const readUser = (id: string) =>
      asAdmin(async (client) => {
        const result = await client.query<{ status: string }>(
          'SELECT status FROM core.users WHERE id = $1',
          [id],
        );
        return result.rows[0]?.status;
      });

    it.each([
      ["UPDATE core.users SET email = 'x@example.com'"],
      ["UPDATE core.users SET idp_subject = 'x'"],
      ["UPDATE core.users SET status = 'disabled'"],
      ["UPDATE core.users SET status = 'active'"],
      ["UPDATE core.users SET display_name = 'x'"],
    ])(
      'refuses anything but a tombstone, even for a member of its own tenant: %s',
      async (sqlText) => {
        await expect(
          asProvisioner({ tenantId: a.tenantId }, (trx) => sql.raw(sqlText).execute(trx)),
        ).rejects.toThrow(/row-level security/);
      },
    );

    it('refuses a half tombstone that the table would not accept', async () => {
      await expect(
        asProvisioner({ tenantId: a.tenantId }, (trx) =>
          trx
            .updateTable('core.users')
            .set({ status: 'deleted', email: 'x@example.com' })
            .where('id', '=', a.userId)
            .execute(),
        ),
      ).rejects.toThrow(/users_deleted_tombstone/);
    });

    it('leaves a person of another tenant alone: no row is reached', async () => {
      const result = await asProvisioner({ tenantId: a.tenantId }, (trx) =>
        trx
          .updateTable('core.users')
          .set(tombstone(b.userId))
          .where('id', '=', b.userId)
          .executeTakeFirst(),
      );
      expect(result.numUpdatedRows).toBe(0n);
      expect(await readUser(b.userId)).toBe('active');
    });

    it('makes the tombstone of a member of its own tenant', async () => {
      const person = await seedTenantWithMember();
      const result = await asProvisioner({ tenantId: person.tenantId }, (trx) =>
        trx
          .updateTable('core.users')
          .set(tombstone(person.userId))
          .where('id', '=', person.userId)
          .executeTakeFirst(),
      );
      expect(result.numUpdatedRows).toBe(1n);
      expect(await readUser(person.userId)).toBe('deleted');
    });

    it('counts a person across tenants only while that person is named, and never widens other reads', async () => {
      const unnamed = await asProvisioner({ tenantId: a.tenantId }, (trx) =>
        trx
          .selectFrom('core.memberships')
          .select('user_id')
          .where('user_id', '=', b.userId)
          .execute(),
      );
      expect(unnamed).toEqual([]);
      const named = await asProvisioner({ tenantId: a.tenantId }, async (trx) => {
        await sql`SELECT set_config('app.probe_user_id', ${b.userId}, true)`.execute(trx);
        return trx
          .selectFrom('core.memberships')
          .select('tenant_id')
          .where('user_id', '=', b.userId)
          .execute();
      });
      expect(named).toEqual([{ tenant_id: b.tenantId }]);
      // Naming one person does not show anyone else's memberships.
      const others = await asProvisioner({ tenantId: a.tenantId }, async (trx) => {
        await sql`SELECT set_config('app.probe_user_id', ${b.userId}, true)`.execute(trx);
        return trx.selectFrom('core.memberships').select('user_id').execute();
      });
      expect(new Set(others.map((row) => row.user_id))).toEqual(new Set([a.userId, b.userId]));
      // A value that is not a user id sees nothing extra.
      const junk = await asProvisioner({ tenantId: a.tenantId }, async (trx) => {
        await sql`SELECT set_config('app.probe_user_id', 'not-a-uuid', true)`.execute(trx);
        return trx.selectFrom('core.memberships').select('tenant_id').execute();
      });
      expect(junk).toEqual([{ tenant_id: a.tenantId }]);
    });
  });

  it('sets a budget only in its tenant scope', async () => {
    const updated = await asProvisioner({ tenantId: a.tenantId }, (trx) =>
      trx
        .updateTable('core.tenant_budgets')
        .set({ monthly_cap_micros: '7000000' })
        .where('tenant_id', 'in', [a.tenantId, b.tenantId])
        .executeTakeFirst(),
    );
    expect(updated.numUpdatedRows).toBe(1n);
  });

  it('finds no invitation without a scope or a presented token', async () => {
    const seen = await asProvisioner({}, (trx) =>
      trx.selectFrom('core.invitations').select('id').execute(),
    );
    expect(seen).toEqual([]);
  });

  it('finds exactly the invitation whose token hash is presented, in any tenant', async () => {
    const seen = await asProvisioner({ tokenSha256: tokenHash.b }, (trx) =>
      trx.selectFrom('core.invitations').select(['id', 'tenant_id']).execute(),
    );
    expect(seen).toEqual([{ id: invitations.b, tenant_id: b.tenantId }]);
  });

  it.each(['not-hex', 'A1'.repeat(32), 'a1'.repeat(31)])(
    'fails closed on a malformed token hash setting: %s',
    async (setting) => {
      const seen = await asProvisioner({ tokenSha256: setting }, (trx) =>
        trx.selectFrom('core.invitations').select('id').execute(),
      );
      expect(seen).toEqual([]);
    },
  );

  it("sees only the scoped tenant's invitations and cannot revoke another tenant's", async () => {
    const result = await asProvisioner({ tenantId: a.tenantId }, async (trx) => ({
      seen: await trx.selectFrom('core.invitations').select('id').execute(),
      revoked: await trx
        .updateTable('core.invitations')
        .set({ revoked_at: new Date() })
        .where('id', '=', invitations.b)
        .executeTakeFirst(),
    }));
    expect(result.seen).toEqual([{ id: invitations.a }]);
    expect(result.revoked.numUpdatedRows).toBe(0n);
  });

  it("cannot accept another tenant's invitation found by its token", async () => {
    // Read access by token does not extend to writes: those need the invitation's tenant scope.
    const result = await asProvisioner({ tokenSha256: tokenHash.b }, (trx) =>
      trx
        .updateTable('core.invitations')
        .set({ accepted_at: new Date(), accepted_by: b.userId })
        .where('id', '=', invitations.b)
        .executeTakeFirst(),
    );
    expect(result.numUpdatedRows).toBe(0n);
  });

  it("cannot append to another tenant's audit chain", async () => {
    await expect(
      asProvisioner({ tenantId: a.tenantId }, (trx) =>
        trx
          .insertInto('core.audit_chain_heads')
          .values({ tenant_id: b.tenantId, last_seq: '0', last_hash: Buffer.alloc(32) })
          .execute(),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it.each([
    // The token hash itself never leaves the database.
    ['SELECT token_sha256 FROM core.invitations'],
    ['DELETE FROM core.invitations'],
    ["UPDATE core.invitations SET email = 'x@example.com'"],
    ['UPDATE core.invitations SET expires_at = now()'],
    // Tenants are never renamed, re-keyed or deleted on this path.
    ["UPDATE core.tenants SET name = 'x'"],
    ["UPDATE core.tenants SET slug = 'x'"],
    ['DELETE FROM core.tenants'],
    // Identities are created once, and rewritten only into a tombstone (below); never deleted.
    ['DELETE FROM core.users'],
    // A membership's role changes; its tenant and user never do.
    ['UPDATE core.memberships SET tenant_id = gen_random_uuid()'],
    ['UPDATE core.memberships SET user_id = gen_random_uuid()'],
    ["UPDATE core.tenant_budgets SET currency = 'THB'"],
    ['DELETE FROM core.tenant_budgets'],
    // Operators are granted by SQL only (provision-founder.sql).
    ['SELECT count(*) FROM core.platform_operators'],
    ['INSERT INTO core.platform_operators (user_id) VALUES (gen_random_uuid())'],
    // The audit chain is append-only, and nothing else in any schema is reachable.
    ['SELECT count(*) FROM core.audit_events'],
    ['DELETE FROM core.audit_chain_heads'],
    ['SELECT count(*) FROM core.cost_entries'],
    ['SELECT count(*) FROM core.outbox_events'],
    ['SELECT count(*) FROM core.approval_requests'],
    ['SELECT count(*) FROM brand_brain.brands'],
    ['SELECT count(*) FROM vault.credentials'],
  ])('is denied: %s', async (statement) => {
    await expect(
      asProvisioner({ tenantId: a.tenantId }, (trx) => sql.raw(statement).execute(trx)),
    ).rejects.toThrow(/permission denied/);
  });
});

/**
 * agency_app's write privileges on every analytics and vault table (migrations 0013–0020), and a
 * statement that inserts one row for the tenant `t`. The grant test above pins the same matrix.
 */
const WAREHOUSE_TABLES: readonly {
  readonly table: string;
  readonly update: boolean;
  readonly delete: boolean;
  readonly insertFor: (t: AnalyticsSeed) => RawBuilder<unknown>;
}[] = [
  {
    table: 'vault.credentials',
    update: true,
    delete: true,
    insertFor: (t) =>
      sql`INSERT INTO vault.credentials (id, tenant_id, provider, purpose, label, key_id, wrapped_key,
            iv, ciphertext, auth_tag, rotate_after, created_by_type, created_by_id)
          VALUES (${uuidV7Generator.next()}, ${t.tenantId}, 'meta_ads', 'write', 'Planted', 'seed-key',
            decode(repeat('01', 384), 'hex'), decode(repeat('02', 12), 'hex'),
            decode(repeat('03', 32), 'hex'), decode(repeat('04', 16), 'hex'),
            now() + interval '90 days', 'system', 'test')`,
  },
  {
    table: 'analytics.connections',
    update: true,
    delete: true,
    insertFor: (t) =>
      sql`INSERT INTO analytics.connections (id, tenant_id, brand_id, provider, external_account, history_start)
          VALUES (${uuidV7Generator.next()}, ${t.tenantId}, ${t.brandId}, 'search_console',
            'sc-domain:planted.example', '2026-01-01')`,
  },
  {
    table: 'analytics.sync_runs',
    update: false,
    delete: false,
    insertFor: (t) =>
      sql`INSERT INTO analytics.sync_runs (id, tenant_id, connection_id, window_start, window_end,
            status, workflow_id, started_at, finished_at)
          VALUES (${uuidV7Generator.next()}, ${t.tenantId}, ${t.searchConsoleId}, '2026-11-08',
            '2026-11-08', 'succeeded', 'planted', now(), now())`,
  },
  {
    table: 'analytics.search_console_daily',
    update: true,
    delete: true,
    insertFor: (t) =>
      sql`INSERT INTO analytics.search_console_daily (tenant_id, connection_id, date, page, query,
            country, device, clicks, impressions, position, sync_run_id)
          VALUES (${t.tenantId}, ${t.searchConsoleId}, '2026-11-02', 'https://example.com/planted',
            'planted', 'tha', 'DESKTOP', 1, 1, 1, ${t.syncRunId})`,
  },
  {
    table: 'analytics.search_console_site_daily',
    update: true,
    delete: true,
    insertFor: (t) =>
      sql`INSERT INTO analytics.search_console_site_daily (tenant_id, connection_id, date, clicks,
            impressions, position, sync_run_id)
          VALUES (${t.tenantId}, ${t.searchConsoleId}, '2026-11-02', 1, 1, 1, ${t.syncRunId})`,
  },
  {
    table: 'analytics.ga4_daily',
    update: true,
    delete: true,
    insertFor: (t) =>
      sql`INSERT INTO analytics.ga4_daily (tenant_id, connection_id, date, channel_group, source,
            medium, campaign, landing_page, device, sessions, total_users, new_users,
            engaged_sessions, key_events, revenue_minor, currency, sync_run_id)
          VALUES (${t.tenantId}, ${t.ga4Id}, '2026-11-02', 'Direct', '(direct)', '(none)',
            '(not set)', '/planted', 'desktop', 1, 1, 1, 1, 0, 0, 'THB', ${t.syncRunId})`,
  },
  {
    table: 'analytics.meta_ads_daily',
    update: true,
    delete: true,
    insertFor: (t) =>
      sql`INSERT INTO analytics.meta_ads_daily (tenant_id, connection_id, date, campaign_id,
            campaign_name, impressions, clicks, spend_minor, currency, leads, purchases,
            purchase_value_minor, sync_run_id)
          VALUES (${t.tenantId}, ${t.metaAdsId}, '2026-11-02', '1201', 'Planted', 1, 0, 0, 'THB',
            0, 0, 0, ${t.syncRunId})`,
  },
  {
    table: 'analytics.anomalies',
    update: true,
    delete: false,
    insertFor: (t) =>
      sql`INSERT INTO analytics.anomalies (id, tenant_id, brand_id, metric, date, value, expected,
            deviation_pct, z_score, baseline_size, direction, severity, detected_by)
          VALUES (${uuidV7Generator.next()}, ${t.tenantId}, ${t.brandId}, 'key_events',
            '2026-11-02', 5, 1, 400, 4, 4, 'up', 'info', 'planted')`,
  },
];

const AGENT_VIEWS = [
  'analytics_read.ga4_daily',
  'analytics_read.marketing_daily',
  'analytics_read.meta_ads_daily',
  'analytics_read.search_console_daily',
] as const;

const AGENT_FACT_TABLES = [
  'analytics.ga4_daily',
  'analytics.meta_ads_daily',
  'analytics.search_console_daily',
  'analytics.search_console_site_daily',
] as const;

describe('analytics warehouse and credential vault (ADR 0028)', () => {
  let app: Database;
  let relay: Database;
  let reader: Database;
  let a: AnalyticsSeed;
  let b: AnalyticsSeed;
  const pausedConnectionId = uuidV7Generator.next();

  beforeAll(async () => {
    app = appDatabase();
    relay = databaseAs(postgres().relayUrl, 'relay-warehouse-tests');
    reader = databaseAs(postgres().readerUrl, 'agent-reader-tests');
    const [tenantA, tenantB] = await Promise.all([seedTenantWithMember(), seedTenantWithMember()]);
    [a, b] = await asAdmin(async (client) => {
      const seeds: AnalyticsSeed[] = [];
      for (const tenant of [tenantA, tenantB]) {
        const brandId = uuidV7Generator.next();
        await client.query(
          `INSERT INTO brand_brain.brands (id, tenant_id, name) VALUES ($1, $2, 'Brand')`,
          [brandId, tenant.tenantId],
        );
        await seedBooking(client, tenant.tenantId, brandId);
        seeds.push(await seedAnalytics(client, tenant.tenantId, brandId));
      }
      const [seedA, seedB] = seeds;
      if (seedA === undefined || seedB === undefined) throw new Error('seeding failed');
      // Rows the system role's cross-tenant policies must NOT show: a paused connection and a
      // booking that is no longer confirmed, both in tenant B.
      await client.query(
        `INSERT INTO analytics.connections (id, tenant_id, brand_id, provider, external_account, status, history_start)
         VALUES ($1, $2, $3, 'search_console', 'sc-domain:paused.example', 'paused', '2026-01-01')`,
        [pausedConnectionId, seedB.tenantId, seedB.brandId],
      );
      await client.query(`UPDATE booking.bookings SET status = 'completed' WHERE tenant_id = $1`, [
        seedB.tenantId,
      ]);
      return [seedA, seedB] as const;
    });
  });

  afterAll(async () => {
    await Promise.all([app.destroy(), relay.destroy(), reader.destroy()]);
  });

  /** Runs `work` on `db` inside tenant A's access scope. */
  function asTenantA<T>(db: Database, work: (trx: ScopedTransaction) => Promise<T>): Promise<T> {
    return withAccessScope(db, { tenantId: a.tenantId }, work);
  }

  /**
   * Runs `work` as the agent reader sealed to `tenantId`, the way runAgentQuery starts
   * (migration 0024). `readOnly` adds the runner's READ ONLY step; it is off by default so that
   * a denied write reports the missing privilege rather than the read-only transaction.
   */
  function asAgentOf<T>(
    tenantId: TenantId,
    work: (trx: ScopedTransaction) => Promise<T>,
    { readOnly = false } = {},
  ): Promise<T> {
    return reader.transaction().execute(async (trx) => {
      await sql`SELECT analytics.enter_agent_scope(${tenantId})`.execute(trx);
      if (readOnly) await sql`SET TRANSACTION READ ONLY`.execute(trx);
      return work(trx);
    });
  }

  describe('agency_app scoped to tenant A', () => {
    it.each(WAREHOUSE_TABLES)(
      "$table: rejects a row carrying tenant B's tenant_id (WITH CHECK)",
      async ({ insertFor }) => {
        const attempt = asTenantA(app, async (trx) => {
          await insertFor(b).execute(trx);
        });
        await expect(attempt).rejects.toThrow(/violates row-level security policy/);
      },
    );

    it.each(WAREHOUSE_TABLES)(
      "$table: cannot SELECT tenant B's rows even by naming them",
      async ({ table }) => {
        const count = await asTenantA(app, async (trx) => {
          const result = await sql<{
            count: number;
          }>`SELECT count(*)::int AS count FROM ${sql.table(table)} WHERE tenant_id = ${b.tenantId}`.execute(
            trx,
          );
          return result.rows[0]?.count;
        });
        expect(count).toBe(0);
      },
    );

    /** UPDATE every tenant B row of `table` from tenant A's scope; resolves to rows changed. */
    const updateTenantB = (table: string) =>
      asTenantA(app, async (trx) => {
        const result =
          await sql`UPDATE ${sql.table(table)} SET tenant_id = tenant_id WHERE tenant_id = ${b.tenantId}`.execute(
            trx,
          );
        return result.numAffectedRows;
      });

    /** DELETE every tenant B row of `table` from tenant A's scope; resolves to rows removed. */
    const deleteTenantB = (table: string) =>
      asTenantA(app, async (trx) => {
        const result =
          await sql`DELETE FROM ${sql.table(table)} WHERE tenant_id = ${b.tenantId}`.execute(trx);
        return result.numAffectedRows;
      });

    const tenantBRowCount = (table: string) =>
      withAccessScope(app, { tenantId: b.tenantId }, async (trx) => {
        const result = await sql<{
          count: number;
        }>`SELECT count(*)::int AS count FROM ${sql.table(table)}`.execute(trx);
        return result.rows[0]?.count;
      });

    it.each(WAREHOUSE_TABLES.filter((t) => t.update))(
      "$table: an UPDATE of tenant B's rows changes nothing",
      async ({ table }) => {
        await expect(updateTenantB(table)).resolves.toBe(0n);
      },
    );

    it.each(WAREHOUSE_TABLES.filter((t) => !t.update))(
      '$table: UPDATE is not granted at all',
      async ({ table }) => {
        await expect(updateTenantB(table)).rejects.toThrow(/permission denied/);
      },
    );

    it.each(WAREHOUSE_TABLES.filter((t) => t.delete))(
      "$table: a DELETE of tenant B's rows removes nothing",
      async ({ table }) => {
        await expect(deleteTenantB(table)).resolves.toBe(0n);
        expect(await tenantBRowCount(table)).toBeGreaterThan(0);
      },
    );

    it.each(WAREHOUSE_TABLES.filter((t) => !t.delete))(
      '$table: DELETE is not granted at all',
      async ({ table }) => {
        await expect(deleteTenantB(table)).rejects.toThrow(/permission denied/);
        expect(await tenantBRowCount(table)).toBeGreaterThan(0);
      },
    );

    it.each(AGENT_VIEWS)('%s: shows tenant A only its own brand', async (view) => {
      const brands = await asTenantA(app, async (trx) => {
        const result = await sql<{
          brand_id: string;
        }>`SELECT DISTINCT brand_id FROM ${sql.table(view)}`.execute(trx);
        return result.rows.map((row) => row.brand_id);
      });
      expect(brands).toEqual([a.brandId]);
    });
  });

  // ADR 0028 §4: the API seals, the worker opens; both are agency_app inside one tenant's scope.
  // Only agency_app may touch the table at all (pinned by the catalog test above).
  describe('vault.credentials access matrix', () => {
    it("lets agency_app store a credential for its own tenant and read back only that tenant's ciphertext", async () => {
      const storedId = uuidV7Generator.next();
      const visible = await asTenantA(app, async (trx) => {
        await sql`INSERT INTO vault.credentials (id, tenant_id, provider, purpose, label, key_id,
                    wrapped_key, iv, ciphertext, auth_tag, rotate_after, created_by_type, created_by_id)
                  VALUES (${storedId}, ${a.tenantId}, 'meta_ads', 'write', 'Meta write token',
                    'seed-key', decode(repeat('01', 384), 'hex'), decode(repeat('02', 12), 'hex'),
                    decode(repeat('05', 32), 'hex'), decode(repeat('04', 16), 'hex'),
                    now() + interval '90 days', 'user', 'test')`.execute(trx);
        const result = await sql<{
          id: string;
        }>`SELECT id FROM vault.credentials
            WHERE id IN (${storedId}, ${a.credentialId}, ${b.credentialId}) AND octet_length(ciphertext) > 0
            ORDER BY id`.execute(trx);
        return result.rows.map((row) => row.id);
      });
      expect(visible).toEqual([a.credentialId, storedId].sort());
    });

    it("lets agency_app revoke its own tenant's credential, never another's", async () => {
      const revoked = await asTenantA(app, async (trx) => {
        const own =
          await sql`UPDATE vault.credentials SET revoked_at = now(), revoked_reason = 'test'
                               WHERE id = ${a.credentialId}`.execute(trx);
        const foreign =
          await sql`UPDATE vault.credentials SET revoked_at = now(), revoked_reason = 'test'
                     WHERE id = ${b.credentialId}`.execute(trx);
        return [own.numAffectedRows, foreign.numAffectedRows];
      });
      expect(revoked).toEqual([1n, 0n]);
    });

    const VAULT_STATEMENTS = [
      'SELECT ciphertext, wrapped_key FROM vault.credentials',
      'SELECT count(*) FROM vault.credentials',
      "UPDATE vault.credentials SET label = 'x'",
      'DELETE FROM vault.credentials',
    ];

    it.each(VAULT_STATEMENTS)(
      'the agent reader cannot even look into the vault: %s',
      async (statement) => {
        const attempt = asAgentOf(a.tenantId, async (trx) => {
          await sql.raw(statement).execute(trx);
        });
        await expect(attempt).rejects.toThrow(/permission denied for schema vault/);
      },
    );

    it.each(VAULT_STATEMENTS)(
      'the outbox relay cannot even look into the vault: %s',
      async (statement) => {
        const attempt = asTenantA(relay, async (trx) => {
          await sql.raw(statement).execute(trx);
        });
        await expect(attempt).rejects.toThrow(/permission denied for schema vault/);
      },
    );
  });

  describe('agency_agent_reader (the agents read path, ADR 0028 §5)', () => {
    it.each(AGENT_VIEWS)("%s: shows only the scoped tenant's brand", async (view) => {
      const brands = await asAgentOf(a.tenantId, async (trx) => {
        const result = await sql<{
          brand_id: string;
        }>`SELECT DISTINCT brand_id FROM ${sql.table(view)}`.execute(trx);
        return result.rows.map((row) => row.brand_id);
      });
      expect(brands).toEqual([a.brandId]);
    });

    it.each(AGENT_VIEWS)(
      '%s: ignores app.tenant_id, which agent SQL could rewrite (migration 0024)',
      async (view) => {
        const count = await asTenantA(reader, async (trx) => {
          const result = await sql<{
            count: number;
          }>`SELECT count(*)::int AS count FROM ${sql.table(view)}`.execute(trx);
          return result.rows[0]?.count;
        });
        expect(count).toBe(0);
      },
    );

    // The gap migration 0024 closes: set_config is callable by every role, so a single SELECT
    // could point app.tenant_id at another tenant and read its facts in the same statement.
    it('cannot move itself to another tenant with set_config', async () => {
      const seen = await asAgentOf(
        a.tenantId,
        async (trx) => {
          const sameStatement = await sql<{ tenant_id: string }>`
            WITH moved AS MATERIALIZED (SELECT set_config('app.tenant_id', ${b.tenantId}, true) AS t)
            SELECT DISTINCT f.tenant_id FROM moved
              CROSS JOIN LATERAL (SELECT tenant_id FROM analytics.search_console_daily WHERE moved.t IS NOT NULL) f`.execute(
            trx,
          );
          const nextStatement = await sql<{
            tenant_id: string;
          }>`SELECT DISTINCT tenant_id FROM analytics.ga4_daily`.execute(trx);
          return [...sameStatement.rows, ...nextStatement.rows].map((row) => row.tenant_id);
        },
        { readOnly: true },
      );
      expect(seen).toEqual([a.tenantId, a.tenantId]);
    });

    it.each([
      ['inside the read-only transaction', true],
      ['even before it is read-only', false],
    ] as const)('cannot enter a second scope for another tenant %s', async (_when, readOnly) => {
      const attempt = asAgentOf(
        a.tenantId,
        async (trx) => {
          await sql`SELECT analytics.enter_agent_scope(${b.tenantId})`.execute(trx);
        },
        { readOnly },
      );
      await expect(attempt).rejects.toThrow(/already set/);
    });

    it('loses its scope when the transaction ends', async () => {
      await asAgentOf(a.tenantId, () => Promise.resolve());
      const count = await reader.transaction().execute(async (trx) => {
        const result = await sql<{
          count: number;
        }>`SELECT count(*)::int AS count FROM analytics_read.ga4_daily`.execute(trx);
        return result.rows[0]?.count;
      });
      expect(count).toBe(0);
    });

    it.each([
      ['the agent reader', 'SELECT count(*) FROM analytics.agent_scopes'],
      ['the agent reader', 'DELETE FROM analytics.agent_scopes'],
      ['agency_app', 'SELECT count(*) FROM analytics.agent_scopes'],
      ['agency_app', 'SELECT analytics.enter_agent_scope(gen_random_uuid())'],
    ] as const)('cannot touch the scope table directly: %s runs %s', async (who, statement) => {
      const run = async (trx: ScopedTransaction) => {
        await sql.raw(statement).execute(trx);
      };
      const attempt = who === 'agency_app' ? asTenantA(app, run) : asAgentOf(a.tenantId, run);
      await expect(attempt).rejects.toThrow(/permission denied/);
    });

    it.each(AGENT_VIEWS)('%s: shows nothing without a tenant scope', async (view) => {
      const count = await withAccessScope(reader, {}, async (trx) => {
        const result = await sql<{
          count: number;
        }>`SELECT count(*)::int AS count FROM ${sql.table(view)}`.execute(trx);
        return result.rows[0]?.count;
      });
      expect(count).toBe(0);
    });

    it.each(AGENT_FACT_TABLES)(
      "%s: direct reads see only the scoped tenant's rows",
      async (table) => {
        const tenants = await asAgentOf(a.tenantId, async (trx) => {
          const result = await sql<{
            tenant_id: string;
          }>`SELECT DISTINCT tenant_id FROM ${sql.table(table)}`.execute(trx);
          return result.rows.map((row) => row.tenant_id);
        });
        expect(tenants).toEqual([a.tenantId]);
      },
    );

    it.each([
      // Secret or operational columns of connections stay out of reach.
      ['SELECT credential_id FROM analytics.connections'],
      ['SELECT last_error FROM analytics.connections'],
      ['SELECT last_synced_at, data_seen_at FROM analytics.connections'],
      // Tables outside the read path.
      ['SELECT count(*) FROM analytics.sync_runs'],
      ['SELECT count(*) FROM analytics.anomalies'],
      ['SELECT count(*) FROM core.tenants'],
      ['SELECT count(*) FROM core.audit_events'],
      ['SELECT count(*) FROM booking.customers'],
      ['SELECT count(*) FROM brand_brain.documents'],
      ['SELECT count(*) FROM pipeline.contacts'],
      // No writes of any kind.
      ['UPDATE analytics.search_console_daily SET clicks = clicks'],
      ['DELETE FROM analytics.ga4_daily'],
      ['TRUNCATE analytics.meta_ads_daily'],
      ["UPDATE analytics.connections SET status = 'paused'"],
    ])('is denied: %s', async (statement) => {
      const attempt = asAgentOf(a.tenantId, async (trx) => {
        await sql.raw(statement).execute(trx);
      });
      await expect(attempt).rejects.toThrow(/permission denied/);
    });
  });

  // The worker's system role (agency_outbox_relay) reads across tenants on purpose. These are the
  // two intended exceptions next to the warehouse; anything wider must fail here.
  describe('the system role: sync scheduler and reminder scan', () => {
    it('lets the scheduler see active connections of every tenant, never a paused one', async () => {
      const seen = await relay
        .selectFrom('analytics.connections')
        .select(['tenant_id', 'id', 'status', 'last_synced_at'])
        .where('tenant_id', 'in', [a.tenantId, b.tenantId])
        .execute();
      const expected = [a, b].flatMap((t) => [t.searchConsoleId, t.ga4Id, t.metaAdsId]);
      expect(seen.map((row) => row.id).sort()).toEqual(expected.sort());
      expect(seen.every((row) => row.status === 'active')).toBe(true);
      expect(seen.map((row) => row.id)).not.toContain(pausedConnectionId);
    });

    it('lets the reminder scan see confirmed bookings of every tenant, nothing else', async () => {
      const seen = await relay
        .selectFrom('booking.bookings')
        .select(['tenant_id', 'status'])
        .where('tenant_id', 'in', [a.tenantId, b.tenantId])
        .execute();
      // Tenant B's only booking is completed, so only tenant A's confirmed one shows.
      expect(seen).toEqual([{ tenant_id: a.tenantId, status: 'confirmed' }]);
    });

    it.each([
      // Which client, which account and which credential stay hidden from the scheduler.
      ['SELECT brand_id FROM analytics.connections'],
      ['SELECT external_account FROM analytics.connections'],
      ['SELECT credential_id FROM analytics.connections'],
      ['SELECT last_error FROM analytics.connections'],
      ["UPDATE analytics.connections SET status = 'paused'"],
      ['DELETE FROM analytics.connections'],
      // Facts are read and written inside a tenant scope as agency_app instead.
      ['SELECT count(*) FROM analytics.search_console_daily'],
      ['SELECT count(*) FROM analytics.ga4_daily'],
      ['SELECT count(*) FROM analytics.meta_ads_daily'],
      ['SELECT count(*) FROM analytics.sync_runs'],
      ['SELECT count(*) FROM analytics.anomalies'],
      ['SELECT count(*) FROM analytics_read.marketing_daily'],
      // The posting schedule never sees which Page, its token or what was posted.
      ['SELECT external_id FROM content.channel_accounts'],
      ['SELECT credential_id FROM content.channel_accounts'],
      ['SELECT brand_id FROM content.channel_accounts'],
      ['SELECT insights_error FROM content.channel_accounts'],
      ['SELECT count(*) FROM content.channel_weeks'],
      ['SELECT count(*) FROM content.channel_posts'],
      ['UPDATE content.channel_accounts SET auto_post_since = now()'],
      ['SELECT external_id FROM content.publications'],
      ['SELECT item_id FROM content.publications'],
      ['SELECT error FROM content.publications'],
      ['UPDATE content.publications SET status = status'],
      // The weekly ideas schedule never sees which brand, or who switched it.
      ['SELECT brand_id FROM content.weekly_idea_settings'],
      ['SELECT changed_by_id FROM content.weekly_idea_settings'],
      ['UPDATE content.weekly_idea_settings SET enabled = true'],
      // The reminder scan never sees who the customer is or what they paid.
      ['SELECT customer_id FROM booking.bookings'],
      ['SELECT price_minor FROM booking.bookings'],
      ['SELECT count(*) FROM booking.customers'],
      ["UPDATE booking.bookings SET status = 'cancelled'"],
    ])('is denied: %s', async (statement) => {
      await expect(sql.raw(statement).execute(relay)).rejects.toThrow(/permission denied/);
    });
  });
});
