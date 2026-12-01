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
