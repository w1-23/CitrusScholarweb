import { useEffect, useRef } from "react";

import type { ChatMessage, Citation } from "../lib/types";
import { CitationList } from "./CitationChip";
import { IconCheck, IconCross, IconSend, IconSpinner } from "./Icons";
import { Markdown } from "./Markdown";

function usedCitations(message: ChatMessage): Citation[] {
  const used = new Set(
    Array.from(message.text.matchAll(/\[(\d+)\]/g), (match) => Number(match[1])),
  );
  if (!used.size) return message.citations;
  return message.citations.filter((citation) => used.has(citation.n));
}

const TOOL_LABEL: Record<string, string> = {
  knowledge_search: "检索科研知识库",
  academic_search: "检索外部学术库",
};

export function MessageList({
  messages,
  streaming,
  onCite,
}: {
  messages: ChatMessage[];
  streaming: boolean;
  onCite: (citation: Citation) => void;
}) {
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: streaming ? "auto" : "smooth", block: "end" });
  }, [messages, streaming]);

  return (
    <div className="chat-scroll">
      <div className="chat-column">
        {messages.map((message) =>
          message.role === "user" ? (
            <div className="msg user" key={message.id}>
              {message.image && <img className="msg-image" src={message.image} alt="提问图片" />}
              <div className="bubble">{message.text || "（图片提问）"}</div>
            </div>
          ) : (
            <div className="msg assistant" key={message.id}>
              {message.tools.length > 0 && (
                <div className="tools">
                  {message.tools.map((tool, index) => (
                    <span className={`tool-chip ${tool.status}`} key={`${tool.name}-${index}`}>
                      <span className="spinner">
                        {tool.status === "running" ? <IconSpinner /> : tool.status === "failed" ? <IconCross /> : <IconCheck />}
                      </span>
                      {TOOL_LABEL[tool.name] ?? tool.name}
                    </span>
                  ))}
                </div>
              )}
              {message.text ? (
                <Markdown
                  text={message.text}
                  onCite={(index) => {
                    const citation = message.citations.find((item) => item.n === index);
                    if (citation) onCite(citation);
                  }}
                />
              ) : (
                message.streaming && (
                  <div className="tool-chip running" style={{ alignSelf: "flex-start" }}>
                    <span className="spinner">
                      <IconSpinner />
                    </span>
                    正在检索与思考…
                  </div>
                )
              )}
              {message.error && <div className="error" role="alert">{message.error}</div>}
              <CitationList citations={usedCitations(message)} onOpen={onCite} />
            </div>
          ),
        )}
        <div ref={bottom} />
      </div>
    </div>
  );
}

export function EmptyState({
  suggestions,
  onPick,
  loggedIn,
}: {
  suggestions: string[];
  onPick: (text: string) => void;
  loggedIn: boolean;
}) {
  return (
    <div className="chat-scroll">
      <div className="empty" style={{ minHeight: 420 }}>
        <h3>今天研究点什么？</h3>
        <p>知识库与外部学术库由服务器统一检索，回答只引用真实来源；每人每天 10 次对话，会话保留 7 天后自动删除。</p>
        <div className="suggestions">
          {suggestions.map((item) => (
            <button key={item} type="button" onClick={() => onPick(item)}>
              {item}
            </button>
          ))}
        </div>
        {!loggedIn && (
          <div className="login-cta">
            <a className="btn primary" href="/login">
              <IconSend size={14} /> 登录后提问
            </a>
            <span>Web 账号独立于 Desktop，注册后即可使用</span>
          </div>
        )}
      </div>
    </div>
  );
}
