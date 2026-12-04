import { q, q1 } from "./db";

export interface CampaignStats {
  total_imported: number;
  dropped_blank_email: number;
  dropped_malformed_email: number;
  dropped_duplicate_email: number;
  after_cleaning: number;
  company_fit: number;
  company_no_fit: number;
  title_fit: number;
  title_no_fit: number;
  dropped_personal_email: number;
  dropped_domain_mismatch: number;
  final_qualified: number;
  import_errors: number;
  companies_total: number;
  companies_scored: number;
  companies_fit: number;
  titles_total: number;
  titles_scored: number;
  titles_fit: number;
  post_checks_total: number;
  post_checks_done: number;
}

export async function computeStats(campaignId: string): Promise<CampaignStats> {
  const [leads, companies, titles, errors] = await Promise.all([
    q1(
      `SELECT
         count(*)::int AS total_imported,
         count(*) FILTER (WHERE drop_reason = 'blank_email')::int AS dropped_blank_email,
         count(*) FILTER (WHERE drop_reason = 'malformed_email')::int AS dropped_malformed_email,
         count(*) FILTER (WHERE drop_reason = 'duplicate_email')::int AS dropped_duplicate_email,
         count(*) FILTER (WHERE drop_reason IS NULL
                             OR drop_reason NOT IN ('blank_email','malformed_email','duplicate_email'))::int AS after_cleaning,
         count(*) FILTER (WHERE company_fit = 'fit')::int AS company_fit,
         count(*) FILTER (WHERE company_fit = 'no_fit')::int AS company_no_fit,
         count(*) FILTER (WHERE title_fit = 'fit')::int AS title_fit,
         count(*) FILTER (WHERE title_fit = 'no_fit')::int AS title_no_fit,
         count(*) FILTER (WHERE drop_reason = 'personal_email')::int AS dropped_personal_email,
         count(*) FILTER (WHERE drop_reason = 'domain_mismatch')::int AS dropped_domain_mismatch,
         count(*) FILTER (WHERE qualified)::int AS final_qualified,
         count(*) FILTER (WHERE title_fit = 'fit')::int AS post_checks_total,
         count(*) FILTER (WHERE title_fit = 'fit' AND post_checked)::int AS post_checks_done
       FROM leads WHERE campaign_id = $1`,
      [campaignId],
    ),
    q1(
      `SELECT count(*)::int AS companies_total,
              count(fit)::int AS companies_scored,
              count(*) FILTER (WHERE fit = 'fit')::int AS companies_fit
       FROM companies WHERE campaign_id = $1`,
      [campaignId],
    ),
    q1(
      `SELECT count(*)::int AS titles_total,
              count(fit)::int AS titles_scored,
              count(*) FILTER (WHERE fit = 'fit')::int AS titles_fit
       FROM titles WHERE campaign_id = $1`,
      [campaignId],
    ),
    q1(`SELECT count(*)::int AS import_errors FROM import_errors WHERE campaign_id = $1`, [campaignId]),
  ]);
  return { ...leads, ...companies, ...titles, ...errors } as CampaignStats;
}

export async function saveStats(campaignId: string) {
  const stats = await computeStats(campaignId);
  await q(`UPDATE campaigns SET stats = $2, updated_at = now() WHERE id = $1`, [campaignId, stats]);
  return stats;
}
