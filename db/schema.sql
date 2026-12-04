-- Idempotent schema. Applied by `npm run db:migrate`.
CREATE TABLE IF NOT EXISTS campaigns (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  -- draft | queued | running | awaiting_review | paused | completed | failed
  status          text NOT NULL DEFAULT 'draft',
  -- import | clean | prompts | company_fit | title_fit | post_checks | done
  stage           text NOT NULL DEFAULT 'import',
  auto_start      boolean NOT NULL DEFAULT false,
  csv_filename    text,
  csv_headers     jsonb NOT NULL DEFAULT '[]'::jsonb,
  icp_filename    text,
  icp_text        text,
  company_prompt  text,
  title_prompt    text,
  prompts_generated_at timestamptz,
  prompts_edited_at    timestamptz,
  stats           jsonb NOT NULL DEFAULT '{}'::jsonb,
  error           text,
  locked_by       text,
  lock_expires_at timestamptz,
  started_at      timestamptz,
  completed_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS csv_headers jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE INDEX IF NOT EXISTS campaigns_status_idx ON campaigns (status, lock_expires_at);

CREATE TABLE IF NOT EXISTS leads (
  id                 bigserial PRIMARY KEY,
  campaign_id        uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  row_num            integer NOT NULL,
  raw                jsonb NOT NULL,
  email_raw          text,
  email_norm         text,
  email_valid        boolean NOT NULL DEFAULT false,
  first_name         text,
  last_name          text,
  title              text,
  company_name       text,
  company_domain     text,
  company_key        text,
  title_key          text,
  clean_first_name   text,
  clean_company_name text,
  -- blank_email | malformed_email | duplicate_email | company_no_fit | title_no_fit | personal_email | domain_mismatch
  drop_reason        text,
  company_fit        text,
  title_fit          text,
  post_checked       boolean NOT NULL DEFAULT false,
  qualified          boolean NOT NULL DEFAULT false,
  UNIQUE (campaign_id, row_num)
);
CREATE INDEX IF NOT EXISTS leads_campaign_company_idx ON leads (campaign_id, company_key);
CREATE INDEX IF NOT EXISTS leads_campaign_title_idx ON leads (campaign_id, title_key);
CREATE INDEX IF NOT EXISTS leads_campaign_email_idx ON leads (campaign_id, email_norm);
CREATE INDEX IF NOT EXISTS leads_campaign_qualified_idx ON leads (campaign_id, qualified, id);
CREATE INDEX IF NOT EXISTS leads_campaign_drop_idx ON leads (campaign_id, drop_reason);

-- One row per unique company in a campaign: company fit is decided once per company.
CREATE TABLE IF NOT EXISTS companies (
  campaign_id    uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  key            text NOT NULL,
  name           text,
  domain         text,
  data           jsonb NOT NULL DEFAULT '{}'::jsonb,
  lead_count     integer NOT NULL DEFAULT 0,
  fit            text,
  reason         text,
  attempts       integer NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, key)
);
CREATE INDEX IF NOT EXISTS companies_pending_idx ON companies (campaign_id) WHERE fit IS NULL;

-- One row per unique normalized job title (among company-fit leads).
CREATE TABLE IF NOT EXISTS titles (
  campaign_id    uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  key            text NOT NULL,
  title          text,
  lead_count     integer NOT NULL DEFAULT 0,
  fit            text,
  reason         text,
  attempts       integer NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, key)
);
CREATE INDEX IF NOT EXISTS titles_pending_idx ON titles (campaign_id) WHERE fit IS NULL;

CREATE TABLE IF NOT EXISTS import_errors (
  id           bigserial PRIMARY KEY,
  campaign_id  uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  row_num      integer,
  raw_line     text,
  message      text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS import_errors_campaign_idx ON import_errors (campaign_id);
