import type { AdminOverview, AdminUserRow, Citation, Conversation, DownloadRow, InviteRow, Quota, SiteConfig, User } from "./types";

const TOKEN_KEY = "citrusweb.token";

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function token(): string {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(value: string): void {
  if (value) localStorage.setItem(TOKEN_KEY, value);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set("Accept", "application/json");
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const auth = token();
  if (auth) headers.set("Authorization", `Bearer ${auth}`);
  const response = await fetch(path, { ...init, headers });
  if (!response.ok) {
    let code = "http_error";
    let message = `请求失败（${response.status}）`;
    try {
      const payload = await response.json();
      if (payload?.error) {
        code = payload.error.code || code;
        message = payload.error.message || message;
      }
    } catch {
      /* non-JSON error body */
    }
    if (response.status === 401 && code === "unauthorized") setToken("");
    throw new ApiError(code, message, response.status);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  siteConfig: () => request<SiteConfig>("/api/site/config"),
  downloads: () => request<{ downloads: DownloadRow[]; desktop_version: string }>("/api/site/downloads"),

  register: (email: string, password: string, invite = "", username = "") =>
    request<{ token: string; user: User; quota: Quota }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, invite, username }),
    }),
  login: (identifier: string, password: string) =>
    request<{ token: string; user: User; quota: Quota }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier, password }),
    }),
  me: () => request<{ user: User; quota: Quota }>("/api/auth/me"),
  sendCode: (email: string) => request<{ ok: boolean }>("/api/auth/verification/send", { method: "POST", body: JSON.stringify({ email }) }),

  conversations: () => request<{ conversations: Conversation[]; retention_days: number }>("/api/chat/conversations"),
  conversation: (id: string) =>
    request<{ conversation: Conversation; messages: Array<{ id: string; role: string; content: string; citations: Citation[]; has_image: boolean; created_at: number }> }>(
      `/api/chat/conversations/${id}`,
    ),
  deleteConversation: (id: string) => request<{ ok: boolean }>(`/api/chat/conversations/${id}`, { method: "DELETE" }),
  deleteAll: () => request<{ ok: boolean; deleted: number }>("/api/chat/conversations", { method: "DELETE" }),
  stop: (conversationId: string) =>
    request<{ ok: boolean }>("/api/chat/stop", { method: "POST", body: JSON.stringify({ conversation_id: conversationId }) }),

  adminOverview: () => request<AdminOverview>("/api/admin/overview"),
  adminUsers: (q = "") => request<{ users: AdminUserRow[]; total: number }>(`/api/admin/users?q=${encodeURIComponent(q)}`),
  adminSetStatus: (id: string, status: "active" | "disabled", reason = "") =>
    request<{ ok: boolean }>(`/api/admin/users/${id}/status`, {
      method: "POST",
      body: JSON.stringify({ status, reason }),
    }),
  adminInvites: () => request<{ invites: InviteRow[]; max_uses: number }>("/api/admin/invites"),
  adminCreateInvite: (note: string, maxUses: number) =>
    request<{ invite: InviteRow }>("/api/admin/invites", {
      method: "POST",
      body: JSON.stringify({ note, max_uses: maxUses }),
    }),
  adminRevokeInvite: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/invites/${id}/revoke`, { method: "POST" }),

  upload: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ image_id: string; mime: string; size: number; expires_at: number }>("/api/media", {
      method: "POST",
      body: form,
    });
  },
};

export interface AskHandlers {
  onMeta?: (payload: { conversation_id: string; title: string }) => void;
  onDelta?: (text: string) => void;
  onReset?: () => void;
  onQueue?: (payload: { position?: number; state?: string; limit?: number }) => void;
  onThinking?: (text: string) => void;
  onTool?: (payload: { phase: "start" | "end"; name: string; ok?: boolean; count?: number }) => void;
  onCitations?: (citations: Citation[]) => void;
  onUsage?: (usage: { input: number; output: number; total: number }) => void;
  onDone?: (payload: { conversation_id: string; failed?: boolean; quota?: Quota }) => void;
  onError?: (payload: { code: string; message: string }) => void;
}

/** POST + ReadableStream SSE parser (EventSource cannot POST). */
export async function ask(
  body: { text: string; conversation_id?: string; image_id?: string },
  handlers: AskHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const headers = new Headers({ "Content-Type": "application/json", Accept: "text/event-stream" });
  if (token()) headers.set("Authorization", `Bearer ${token()}`);
  const response = await fetch("/api/chat/ask", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok || !response.body) {
    let message = `提问失败（${response.status}）`;
    let code = "ask_failed";
    try {
      const payload = await response.json();
      message = payload?.error?.message || message;
      code = payload?.error?.code || code;
    } catch {
      /* ignore */
    }
    handlers.onError?.({ code, message });
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      dispatch(frame, handlers);
      boundary = buffer.indexOf("\n\n");
    }
  }
}

function dispatch(frame: string, handlers: AskHandlers): void {
  let event = "message";
  const data: string[] = [];
  for (const raw of frame.split("\n")) {
    if (raw.startsWith("event:")) event = raw.slice(6).trim();
    else if (raw.startsWith("data:")) data.push(raw.slice(5).trimStart());
  }
  if (!data.length) return;
  let payload: any;
  try {
    payload = JSON.parse(data.join("\n"));
  } catch {
    return;
  }
  switch (event) {
    case "meta":
      handlers.onMeta?.(payload);
      break;
    case "delta":
      handlers.onDelta?.(payload.text || "");
      break;
    case "reset":
      handlers.onReset?.();
      break;
    case "queue":
      handlers.onQueue?.(payload);
      break;
    case "thinking":
      handlers.onThinking?.(payload.text || "");
      break;
    case "tool":
      handlers.onTool?.(payload);
      break;
    case "citations":
      handlers.onCitations?.(payload.citations || []);
      break;
    case "usage":
      handlers.onUsage?.(payload);
      break;
    case "done":
      handlers.onDone?.(payload);
      break;
    case "error":
      handlers.onError?.(payload);
      break;
    default:
      break;
  }
}
