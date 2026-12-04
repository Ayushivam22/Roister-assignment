import type { CampaignStats } from "@/lib/stats";

export interface Campaign {
  id: string;
  name: string;
  status: string;
  stage: string;
  auto_start: boolean;
  csv_filename: string | null;
  icp_filename: string | null;
  icp_text: string | null;
  company_prompt: string | null;
  title_prompt: string | null;
  prompts_generated_at: string | null;
  prompts_edited_at: string | null;
  error: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  worker_active: boolean;
  stats: CampaignStats;
}
