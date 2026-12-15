// Forge SQL schema. One migrationRunner chain for the whole app (Forge requirement).
// Runs on install/upgrade (lifecycle trigger), and again only if a query finds a table or
// column missing (repo.js), so ordinary calls spend no SQL requests on schema checks.
//
// v001–v006 are the original tables. Milepost keeps them (decision D1: the
// `commitments` table now stores milestones) and adds one column or index per
// migration (v007–v016), the safest shape for Forge SQL's DDL limits.
import { migrationRunner } from '@forge/sql';

const COMMITMENTS = `CREATE TABLE IF NOT EXISTS commitments (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  customer VARCHAR(255) NOT NULL,
  title VARCHAR(512) NOT NULL,
  due_date DATE NOT NULL,
  value_amount DECIMAL(15,2) NULL,
  value_note VARCHAR(255) NULL,
  renewal_date DATE NULL,
  owner_account_id VARCHAR(128) NULL,
  source_type VARCHAR(32) NOT NULL,
  source_ref VARCHAR(512) NULL,
  source_url VARCHAR(1024) NULL,
  source_excerpt TEXT NULL,
  status VARCHAR(16) NOT NULL,
  projected_date DATE NULL,
  status_reason VARCHAR(1024) NULL,
  created_by VARCHAR(128) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  status_changed_at DATETIME NULL,
  KEY idx_commitments_customer (customer),
  KEY idx_commitments_status (status),
  KEY idx_commitments_due (due_date)
)`;

const LINKS = `CREATE TABLE IF NOT EXISTS commitment_links (
  commitment_id VARCHAR(36) NOT NULL,
  issue_key VARCHAR(64) NOT NULL,
  PRIMARY KEY (commitment_id, issue_key),
  KEY idx_links_issue (issue_key)
)`;

const ALERTS = `CREATE TABLE IF NOT EXISTS alerts (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  commitment_id VARCHAR(36) NOT NULL,
  old_status VARCHAR(16) NULL,
  new_status VARCHAR(16) NOT NULL,
  subject VARCHAR(512) NOT NULL,
  message VARCHAR(2048) NOT NULL,
  draft_subject VARCHAR(512) NULL,
  draft_body TEXT NULL,
  trigger_ref VARCHAR(512) NULL,
  emailed TINYINT(1) NOT NULL DEFAULT 0,
  acknowledged TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  KEY idx_alerts_commitment (commitment_id),
  KEY idx_alerts_created (created_at)
)`;

const SUGGESTIONS = `CREATE TABLE IF NOT EXISTS suggestions (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  customer VARCHAR(255) NULL,
  title VARCHAR(512) NOT NULL,
  due_date DATE NULL,
  date_text VARCHAR(128) NULL,
  excerpt TEXT NULL,
  confidence VARCHAR(16) NULL,
  page_id VARCHAR(64) NULL,
  source_ref VARCHAR(512) NULL,
  source_url VARCHAR(1024) NULL,
  state VARCHAR(16) NOT NULL,
  commitment_id VARCHAR(36) NULL,
  decided_by VARCHAR(128) NULL,
  decided_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  KEY idx_suggestions_state (state),
  KEY idx_suggestions_page (page_id)
)`;

const SNAPSHOTS = `CREATE TABLE IF NOT EXISTS issue_snapshots (
  issue_key VARCHAR(64) NOT NULL PRIMARY KEY,
  projected_date DATE NULL,
  done TINYINT(1) NOT NULL DEFAULT 0,
  slip_count INT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL
)`;

const SETTINGS = `CREATE TABLE IF NOT EXISTS settings (
  k VARCHAR(64) NOT NULL PRIMARY KEY,
  v TEXT NULL
)`;

// One row per milestone per day (decision D6). Feeds the trend chart, the slip chart
// and "why did it move?" with bounded storage.
const HISTORY = `CREATE TABLE IF NOT EXISTS milestone_history (
  milestone_id VARCHAR(36) NOT NULL,
  snap_day DATE NOT NULL,
  milestone_date DATE NOT NULL,
  forecast_date DATE NULL,
  slack_days INT NULL,
  status VARCHAR(16) NOT NULL,
  cause VARCHAR(512) NULL,
  recorded_at DATETIME NOT NULL,
  PRIMARY KEY (milestone_id, snap_day),
  KEY idx_history_day (snap_day)
)`;

const runner = migrationRunner
  .enqueue('v001_create_commitments', COMMITMENTS)
  .enqueue('v002_create_commitment_links', LINKS)
  .enqueue('v003_create_alerts', ALERTS)
  .enqueue('v004_create_suggestions', SUGGESTIONS)
  .enqueue('v005_create_issue_snapshots', SNAPSHOTS)
  .enqueue('v006_create_settings', SETTINGS)
  .enqueue('v007_milestone_type', "ALTER TABLE commitments ADD COLUMN milestone_type VARCHAR(24) NOT NULL DEFAULT 'customer'")
  .enqueue('v008_team', 'ALTER TABLE commitments ADD COLUMN team VARCHAR(64) NULL')
  .enqueue('v009_depends_on', 'ALTER TABLE commitments ADD COLUMN depends_on_id VARCHAR(36) NULL')
  .enqueue('v010_offset_days', 'ALTER TABLE commitments ADD COLUMN offset_days INT NULL')
  .enqueue('v011_timing', "ALTER TABLE commitments ADD COLUMN timing VARCHAR(12) NOT NULL DEFAULT 'by'")
  .enqueue('v012_version_id', 'ALTER TABLE commitments ADD COLUMN version_id VARCHAR(32) NULL')
  .enqueue('v013_baseline_date', 'ALTER TABLE commitments ADD COLUMN baseline_date DATE NULL')
  .enqueue('v014_idx_parent', 'CREATE INDEX idx_commitments_parent ON commitments (depends_on_id)')
  .enqueue('v015_idx_version', 'CREATE INDEX idx_commitments_version ON commitments (version_id)')
  .enqueue('v016_create_milestone_history', HISTORY)
  // Suggestions found in notes carry their guessed type, team and dependency as JSON.
  .enqueue('v017_suggestion_extra', 'ALTER TABLE suggestions ADD COLUMN extra TEXT NULL');

let ready = null;

export function ensureSchema() {
  if (!ready) {
    ready = runner.run().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

/** Retries for up to 60s, as Forge recommends, to ride out DDL rate limits. */
export async function applyMigrations() {
  const deadline = Date.now() + 60000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const applied = await runner.run();
      ready = Promise.resolve(applied);
      return applied;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  throw lastError;
}
