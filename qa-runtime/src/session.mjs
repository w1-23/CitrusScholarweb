import fs from "node:fs";
import path from "node:path";

import {
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
  createAgentSession,
} from "@earendil-works/pi-coding-agent";

import { config, paths } from "./config.mjs";
import { getModel } from "./pi.mjs";
import { QA_SYSTEM_PROMPT } from "./prompt.mjs";
import { TOOL_NAMES, TurnState, createTools } from "./tools.mjs";

/** One conversation == one Pi session == one private directory. */
export class QaRuntime {
  constructor() {
    this.entries = new Map();
    this.creating = new Map();
    this.model = null;
  }

  async init() {
    const { runtime, model } = await getModel();
    this.modelRuntime = runtime;
    this.model = model;
  }

  get size() {
    return this.entries.size;
  }

  // ------------------------------------------------------------------ lookup
  async ensureSession(conversationId, { fresh = false } = {}) {
    const existing = this.entries.get(conversationId);
    if (existing && !fresh) {
      existing.lastUsed = Date.now();
      return existing;
    }
    if (existing && fresh) {
      this._dispose(conversationId, { keepFiles: false });
    }
    const pending = this.creating.get(conversationId);
    if (pending) return pending;
    const promise = this._create(conversationId).finally(() => this.creating.delete(conversationId));
    this.creating.set(conversationId, promise);
    return promise;
  }

  async _create(conversationId) {
    const dir = path.join(paths.sessions, conversationId);
    const work = path.join(dir, "work");
    fs.mkdirSync(work, { recursive: true });

    const entry = { id: conversationId, session: null, turn: null, lastUsed: Date.now(), chain: Promise.resolve() };
    const tools = createTools(() => entry.turn);
    const headerFactory = (pi) => {
      pi.on("before_provider_headers", (event) => {
        event.headers["x-opencode-session"] = `citrusweb-${conversationId.slice(0, 24)}`;
      });
    };
    const resourceLoader = new DefaultResourceLoader({
      cwd: work,
      agentDir: paths.agentDir,
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noContextFiles: true,
      systemPrompt: QA_SYSTEM_PROMPT,
      extensionFactories: [headerFactory],
    });
    await resourceLoader.reload();

    const resumed = latestSessionFile(dir);
    const sessionManager = resumed ? SessionManager.open(resumed) : SessionManager.create(work, dir);
    const { session } = await createAgentSession({
      cwd: work,
      agentDir: paths.agentDir,
      modelRuntime: this.modelRuntime,
      model: this.model,
      sessionManager,
      settingsManager: SettingsManager.inMemory(),
      resourceLoader,
      customTools: tools,
      tools: TOOL_NAMES,
    });
    entry.session = session;
    this.entries.set(conversationId, entry);
    this._evictIfNeeded();
    return entry;
  }

  // --------------------------------------------------------------------- ask
  async ask({ conversationId, text, images = [], emit }) {
    const entry = await this.ensureSession(conversationId);
    const run = entry.chain.then(() => this._runTurn(entry, { text, images, emit }));
    entry.chain = run.catch(() => {});
    return run;
  }

  async _runTurn(entry, { text, images, emit }) {
    const turn = new TurnState();
    entry.turn = turn;
    entry.lastUsed = Date.now();
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    let currentText = "";
    const citationsSent = new Set();
    let settled = false;
    let aborted = false;
    let resolveSettled;
    const finished = new Promise((resolve) => {
      resolveSettled = resolve;
    });

    const unsubscribe = entry.session.subscribe((event) => {
      try {
        if (event.type === "message_update") {
          const stream = event.assistantMessageEvent;
          if (!stream) return;
          if (stream.type === "text_delta" && stream.delta) {
            currentText += stream.delta;
            emit("delta", { text: stream.delta });
          } else if (stream.type === "toolcall_start" && currentText.trim()) {
            // The model narrates before a tool call; the final answer starts after it.
            currentText = "";
            emit("reset", { reason: "tool" });
          } else if (stream.type === "thinking_delta" && stream.delta) {
            emit("thinking", { text: stream.delta });
          }
          return;
        }
        if (event.type === "tool_execution_start") {
          emit("tool", { phase: "start", name: event.toolName, id: event.toolCallId });
          return;
        }
        if (event.type === "tool_execution_end") {
          const details = event.result?.details || {};
          const fresh = Array.isArray(details.citations)
            ? details.citations.filter((row) => row && Number.isInteger(row.n) && !citationsSent.has(row.n))
            : [];
          for (const row of fresh) citationsSent.add(row.n);
          emit("tool", {
            phase: "end",
            name: event.toolName,
            id: event.toolCallId,
            ok: !event.isError,
            ms: event.durationMs ?? null,
            count: fresh.length,
          });
          if (fresh.length) emit("citations", { citations: fresh });
          return;
        }
        if (event.type === "message_end" && event.message?.role === "assistant") {
          currentText = "";
          if (event.message.stopReason === "error") {
            emit("error", {
              code: "model_error",
              message: event.message.errorMessage || "模型调用失败",
            });
          }
          const stats = event.message.usage;
          if (stats) {
            usage.input += Number(stats.input) || 0;
            usage.output += Number(stats.output) || 0;
            usage.cacheRead += Number(stats.cacheRead) || 0;
            usage.cacheWrite += Number(stats.cacheWrite) || 0;
          }
          return;
        }
        if (event.type === "agent_settled") {
          settled = true;
          aborted = Boolean(event.aborted);
          resolveSettled();
          return;
        }
      } catch {
        /* a projection failure must never break the stream */
      }
    });

    const timer = setTimeout(() => {
      if (!settled) {
        entry.session.abort().catch(() => {});
        resolveSettled();
      }
    }, config.askTimeoutMs);

    try {
      const payload = (images || [])
        .filter((image) => image && image.data && image.mime)
        .slice(0, 2)
        .map((image) => ({ type: "image", data: image.data, mimeType: image.mime }));
      await entry.session.prompt(text, payload.length ? { images: payload } : undefined);
      await finished;
    } catch (error) {
      emit("error", {
        code: "runtime_error",
        message: error instanceof Error ? error.message : "问答运行时错误",
      });
    } finally {
      clearTimeout(timer);
      unsubscribe();
      entry.turn = null;
      entry.lastUsed = Date.now();
    }

    emit("usage", {
      input: usage.input,
      output: usage.output,
      cacheRead: usage.cacheRead,
      cacheWrite: usage.cacheWrite,
      total: usage.input + usage.output,
    });
    emit("done", { aborted: aborted || !settled });
  }

  // ------------------------------------------------------------- lifecycle
  async abort(conversationId) {
    const entry = this.entries.get(conversationId);
    if (entry?.session) {
      try {
        await entry.session.abort();
      } catch {
        /* already idle */
      }
    }
  }

  async remove(conversationId) {
    this._dispose(conversationId, { keepFiles: false });
  }

  _dispose(conversationId, { keepFiles = true } = {}) {
    const entry = this.entries.get(conversationId);
    if (entry) {
      try {
        entry.session?.dispose();
      } catch {
        /* dispose is best effort */
      }
      this.entries.delete(conversationId);
    }
    if (!keepFiles) {
      try {
        fs.rmSync(path.join(paths.sessions, conversationId), { recursive: true, force: true });
      } catch {
        /* already gone */
      }
    }
  }

  _evictIfNeeded() {
    if (this.entries.size <= config.maxSessions) return;
    const idle = [...this.entries.values()]
      .filter((entry) => entry.session?.isIdle !== false)
      .sort((left, right) => left.lastUsed - right.lastUsed);
    for (const entry of idle) {
      if (this.entries.size <= config.maxSessions) break;
      this._dispose(entry.id, { keepFiles: true });
    }
  }

  sweep() {
    const cutoff = Date.now() - config.idleMinutes * 60 * 1000;
    for (const entry of [...this.entries.values()]) {
      if (entry.lastUsed < cutoff && entry.session?.isIdle !== false) {
        this._dispose(entry.id, { keepFiles: true });
      }
    }
  }

  disposeAll() {
    for (const key of [...this.entries.keys()]) {
      this._dispose(key, { keepFiles: true });
    }
  }
}

function latestSessionFile(dir) {
  try {
    const files = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((item) => item.isFile() && item.name.endsWith(".jsonl"))
      .map((item) => path.join(dir, item.name))
      .map((file) => ({ file, at: fs.statSync(file).mtimeMs }))
      .sort((left, right) => right.at - left.at);
    return files[0]?.file || null;
  } catch {
    return null;
  }
}
