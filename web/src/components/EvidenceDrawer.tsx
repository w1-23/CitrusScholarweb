import { useEffect } from "react";

import type { Citation } from "../lib/types";
import { cleanTitle } from "./CitationChip";
import { IconClose, IconExternal } from "./Icons";

/** Citation detail: the desktop app's modal styling, reused as-is. */
export function EvidenceDrawer({ citation, onClose }: { citation: Citation; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const paper = citation.kind === "paper";
  const link = citation.url || (citation.doi ? `https://doi.org/${citation.doi}` : "");

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-label="引用详情">
        <header>
          <span className={`badge${paper ? " paper" : ""}`}>{paper ? "外部学术库" : "知识库证据"}</span>
          <h3>{cleanTitle(citation.title)}</h3>
          <button type="button" className="btn ghost" onClick={onClose} aria-label="关闭">
            <IconClose />
          </button>
        </header>
        <div className="body">
          <div className="meta-row">
            {citation.year ? <span>{citation.year}</span> : null}
            {citation.section ? <span>{citation.section}</span> : null}
            {citation.source ? <span>{citation.source}</span> : null}
            {typeof citation.score === "number" && citation.score > 0 ? <span>匹配度 {citation.score.toFixed(2)}</span> : null}
          </div>
          {citation.doi ? <div className="doi">DOI · {citation.doi}</div> : null}
          <p className="page-lede" style={{ margin: "12px 0 6px", fontSize: 12 }}>
            原文片段
          </p>
          <div className="evidence-text">{citation.text || "（该来源没有返回可展示的片段）"}</div>
        </div>
        <footer>
          {link ? (
            <a className="btn primary" href={link} target="_blank" rel="noreferrer noopener">
              <IconExternal /> 打开来源
            </a>
          ) : (
            <span className="hint" style={{ textAlign: "left", paddingTop: 0 }}>
              这条知识库片段没有 DOI，可在知识库中按标题检索原文。
            </span>
          )}
        </footer>
      </div>
    </div>
  );
}
