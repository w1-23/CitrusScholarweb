export interface Citation {
  n: number;
  kind: "library" | "paper";
  title: string;
  section?: string;
  doi?: string;
  url?: string;
  year?: number | null;
  score?: number;
  text?: string;
  source?: string;
  source_id?: string;
  chunk_id?: string;
}

export interface ToolChip {
  name: string;
  status: "running" | "done" | "failed";
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  citations: Citation[];
  tools: ToolChip[];
  streaming?: boolean;
  error?: string;
  image?: string;
}

export interface Conversation {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
  purge_after: number;
  message_count: number;
}

export interface User {
  id: string;
  email: string;
  username?: string;
  display_name: string;
  role: string;
}

export interface Quota {
  limit: number;
  used: number;
  remaining: number | null;
  resets: string;
}

export interface SiteConfig {
  product: string;
  tagline: string;
  registration_mode: "open" | "email" | "invite";
  invite_required?: boolean;
  invite_max_uses?: number;
  concurrency?: { limit: number; queue: number };
  email_verification: boolean;
  retention_days: number;
  context_idle_minutes: number;
  max_question_chars: number;
  max_image_mb: number;
  daily_question_limit: number;
  knowledge_enabled: boolean;
  academic_enabled: boolean;
  desktop_version: string;
  desktop_name?: string;
  product_name?: string;
  suggestions: string[];
}

export interface DownloadRow {
  platform: string;
  version: string;
  file: string;
  bytes: number;
  sha256: string;
  published_at: number;
  notes: string;
  url: string;
}


export interface AdminUserRow {
  id: string;
  email: string;
  username: string;
  display_name: string;
  role: string;
  status: string;
  created_at: number;
  last_login_at: number | null;
  invite_code: string;
  disabled_reason: string;
}

export interface InviteRow {
  id: string;
  code: string;
  note: string;
  max_uses: number;
  used_count: number;
  remaining: number;
  active: boolean;
  created_by: string;
  created_at: number;
  last_used_at: number | null;
}

export interface AdminOverview {
  users: { total: number; active: number; disabled: number; admins: number; registered_today: number };
  invites: { total: number; active: number; used: number; max_uses: number };
  queue: { limit: number; queue_size: number; capacity: number; active: number; waiting: number; served: number; rejected: number };
  retention_days: number;
  daily_question_limit: number;
  registration_mode: string;
}
