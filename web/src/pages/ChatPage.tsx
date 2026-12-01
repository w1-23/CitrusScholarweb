import { useEffect, useRef, useState } from "react";

import { api, ask } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useConversations } from "../lib/conversations";
import { navigate } from "../lib/router";
import { useSite } from "../lib/site";
import type { ChatMessage, Citation } from "../lib/types";
import { Composer } from "../components/Composer";
import { EvidenceDrawer } from "../components/EvidenceDrawer";
import { EmptyState, MessageList } from "../components/MessageList";
import { IconTrash } from "../components/Icons";

export function ChatPage() {
  const { user, quota, setQuota } = useAuth();
  const { config } = useSite();
  const { activeId, setActiveId, reload, resetToken } = useConversations();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [running, setRunning] = useState(false);
  const [drawer, setDrawer] = useState<Citation | null>(null);
  const [error, setError] = useState("");
  const [queueNote, setQueueNote] = useState("");
  const pendingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!activeId || !user || pendingRef.current) return;
    let cancelled = false;
    void (async () => {
      try {
        const out = await api.conversation(activeId);
        if (cancelled) return;
        setMessages(
          out.messages.map((row) => ({
            id: row.id,
            role: row.role === "user" ? "user" : "assistant",
            text: row.content,
            citations: row.citations || [],
            tools: [],
          })),
        );
      } catch {
        if (!cancelled) setMessages([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeId, user]);

  useEffect(() => {
    if (!resetToken) return;
    setMessages([]);
    setError("");
  }, [resetToken]);

  const send = async (text: string, imageId: string | null, preview?: string) => {
    if (!user) {
      navigate("/login");
      return;
    }
    setError("");
    const userMessage: ChatMessage = {
      id: `local-user-${Date.now()}`,
      role: "user",
      text,
      citations: [],
      tools: [],
      image: preview,
    };
    const assistantId = `local-assistant-${Date.now()}`;
    const assistant: ChatMessage = {
      id: assistantId,
      role: "assistant",
      text: "",
      citations: [],
      tools: [],
      streaming: true,
    };
    pendingRef.current = true;
    setMessages((previous) => [...previous, userMessage, assistant]);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const patch = (change: (message: ChatMessage) => ChatMessage) => {
      setMessages((previous) => previous.map((message) => (message.id === assistantId ? change(message) : message)));
    };

    try {
      await ask(
        { text, conversation_id: activeId ?? undefined, image_id: imageId ?? undefined },
        {
          onMeta: (payload) => setActiveId(payload.conversation_id),
          onDelta: (chunk) => patch((message) => ({ ...message, text: message.text + chunk })),
          onReset: () => patch((message) => ({ ...message, text: "" })),
          onQueue: (payload) => {
            if (payload.state === "running") setQueueNote("");
            else if (payload.position && payload.position > 1) setQueueNote(`排队中，前面还有 ${payload.position - 1} 人`);
            else setQueueNote("正在排队…");
          },
          onTool: (payload) =>
            patch((message) => {
              const tools = [...message.tools];
              const index = tools.findIndex((tool) => tool.name === payload.name && tool.status === "running");
              if (payload.phase === "start") tools.push({ name: payload.name, status: "running" });
              else if (index >= 0) tools[index] = { name: payload.name, status: payload.ok === false ? "failed" : "done" };
              return { ...message, tools };
            }),
          onCitations: (citations) =>
            patch((message) => {
              const merged = new Map(message.citations.map((item) => [item.n, item]));
              for (const citation of citations) merged.set(citation.n, citation);
              return { ...message, citations: [...merged.values()] };
            }),
          onDone: (payload) => {
            patch((message) => ({ ...message, streaming: false }));
            setRunning(false);
            if (payload?.quota) setQuota(payload.quota);
            void reload();
          },
          onError: (payload) => {
            patch((message) => ({ ...message, streaming: false, error: payload.message || "回答失败" }));
            setError(payload.message || "回答失败");
          },
        },
        controller.signal,
      );
    } catch (cause) {
      if ((cause as Error)?.name !== "AbortError") {
        setError(cause instanceof Error ? cause.message : "提问失败");
        patch((message) => ({ ...message, streaming: false, error: "提问失败，请重试" }));
      }
    } finally {
      pendingRef.current = false;
      setRunning(false);
      abortRef.current = null;
    }
  };

  const stop = () => {
    abortRef.current?.abort();
    if (activeId) void api.stop(activeId);
    setRunning(false);
    setMessages((previous) => previous.map((message) => (message.streaming ? { ...message, streaming: false } : message)));
  };

  const removeConversation = async () => {
    if (!activeId) return;
    if (!window.confirm("删除这个对话？该对话的问答内容会立即永久删除。")) return;
    try {
      await api.deleteConversation(activeId);
      setMessages([]);
      setActiveId(null);
      void reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除失败");
    }
  };

  const suggestions = config?.suggestions ?? [];

  return (
    <>
      {messages.length === 0 ? (
        <EmptyState suggestions={suggestions} onPick={(text) => void send(text, null)} loggedIn={Boolean(user)} />
      ) : (
        <MessageList messages={messages} streaming={running} onCite={setDrawer} />
      )}
      {queueNote && <div className="queue-note">{queueNote}</div>}
      {error && <div className="error center">{error}</div>}
      <Composer
        onSend={(text, imageId, preview) => void send(text, imageId, preview)}
        running={running}
        onStop={stop}
        disabled={!user}
        maxChars={config?.max_question_chars ?? 2000}
        maxImageMb={config?.max_image_mb ?? 8}
      />
      {messages.length > 0 && (
        <div className="chat-tools">
          <button type="button" className="link-btn" onClick={() => void removeConversation()} disabled={!activeId || running}>
            <IconTrash size={12} /> 删除当前对话
          </button>
          <span>{quota?.limit ? `今日剩余 ${quota.remaining} / ${quota.limit} 次对话` : ""}</span>
        </div>
      )}
      {drawer && <EvidenceDrawer citation={drawer} onClose={() => setDrawer(null)} />}
    </>
  );
}
