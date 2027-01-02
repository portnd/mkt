import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CORE_MIGRATIONS_DIRECTORY, loadMigrations } from './loader.js';

describe('loadMigrations', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'migrations-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('loads and orders .sql files, ignoring other files and folders', async () => {
    await writeFile(join(directory, '0002_second.sql'), 'SELECT 2;');
    await writeFile(join(directory, '0001_first.sql'), 'SELECT 1;');
    await writeFile(join(directory, 'README.md'), '# notes');
    await mkdir(join(directory, '0003_folder.sql'));

    const result = await loadMigrations(directory);
    expect(result.ok && result.value.map((m) => `${String(m.version)}:${m.name}`)).toEqual([
      '1:first',
      '2:second',
    ]);
  });

  it('reports an invalid file name', async () => {
    await writeFile(join(directory, '1_bad.sql'), 'SELECT 1;');
    const result = await loadMigrations(directory);
    expect(result.ok ? undefined : result.error.reason).toBe('invalid_file_name');
  });

  it('reports a version gap', async () => {
    await writeFile(join(directory, '0001_first.sql'), 'SELECT 1;');
    await writeFile(join(directory, '0003_third.sql'), 'SELECT 3;');
    const result = await loadMigrations(directory);
    expect(result.ok ? undefined : result.error.reason).toBe('version_gap');
  });

  it('loads the shipped core migrations in order', async () => {
    const result = await loadMigrations(CORE_MIGRATIONS_DIRECTORY);
    expect(result.ok && result.value.map((m) => m.name)).toEqual([
      'core_foundation',
      'core_tenancy',
      'core_audit',
      'core_workflow_support',
      'core_outbox_relay_and_budgets',
      'core_outbox_relay_queue_index',
      'core_outbox_validate_terminal_state',
      'core_approval_kind_length',
      'core_approval_kind_length_validate',
      'brand_brain_foundation',
      'brand_brain_document_erasure',
      'brand_brain_profile_extractions',
      'vault_credentials',
      'analytics_foundation',
      'analytics_ga4',
      'analytics_connection_data_seen',
      'analytics_meta_ads',
      'onboarding_foundation',
      'booking_foundation',
      'analytics_anomalies',
      'pipeline_foundation',
      'content_foundation',
      'feedback_foundation',
      'analytics_agent_scope',
      'media_foundation',
      'growth_content_loop',
      'content_item_embeddings',
      'insight_foundation',
      'content_items_persona_index',
      'content_items_persona_validate',
      'web_launch_research',
      'web_research_programs',
      'web_keywords_program_index',
      'web_competitors_program_index',
      'web_competitor_gaps_program_index',
      'web_opportunities_program_index',
      'web_geo_questions_program_index',
      'web_geo_observations_program_index',
      'web_geo_baselines_program_index',
      'web_performance_runs_program_index',
      'web_performance_runs_program_requested_index',
      'web_research_dossiers_program_index',
      'web_launch_research_dossier_index',
      'web_research_programs_validate',
      'web_research_dossier_fks_validate',
      'business_model_playbooks',
      'business_model_playbooks_validate',
      'local_search_foundation',
      'core_provisioning',
      'insight_planner_exports',
      'insight_evidence_method_validate',
      'core_invitations_service_clock',
      'analytics_search_console_site_totals',
      'reporting_foundation',
      'local_search_reviews_reviewed_on_index',
      'booking_bookings_created_index',
      'pipeline_deals_created_index',
      'content_media',
      'content_publishing',
      'content_media_reviews',
      'content_media_sets',
      'content_media_sets_validate',
      'content_items_team_passed_idx',
      'brand_tools',
      'brand_promotions',
      'content_review_rounds_shown',
      'content_item_reviews_media_idx',
      'content_production_jobs',
      'content_workshop',
      'content_production_styles',
      'content_production_styles_validate',
      'content_production_helpers',
      'content_production_basis',
      'content_production_basis_validate',
      'content_production_templates',
      'content_production_templates_validate',
      'core_users_deleted',
      'core_users_deleted_validate',
      'content_production_instruction',
      'content_production_instruction_validate',
      'local_search_store_code',
      'local_search_store_code_validate',
      'local_search_store_code_key',
      'local_search_performance',
      'content_platform_metrics',
      'content_platform_metrics_validate',
      'growth_inspiration_links',
      'growth_inspiration_keys',
      'content_production_learn',
      'content_production_learn_validate',
      'content_production_learn_index',
      'web_client_read',
      'brand_report_channels',
      'content_channel_results',
      'content_weekly_idea_settings',
      'growth_inbox_questions',
      'content_facebook_reach_unknown',
      'content_instagram_post_reads',
    ]);
  });
});
