import type { Citation } from "../lib/types";
import { IconBook, IconPaper } from "./Icons";

export function cleanTitle(title: string): string {
  const base = (title || "").split("/").pop() || title || "文献";
  return base
    .replace(/\.md$/i, "")
    .replace(/^\d+_paper_[0-9a-f]+_\d+_[A-Z]_/i, "")
    .replace(/[_-]+/g, " ")
    .trim()
    .slice(0, 90) || "文献";
}

export function CitationChip({ citation, onOpen }: { citation: Citation; onOpen: (citation: Citation) => void }) {
  const paper = citation.kind === "paper";
  const label = cleanTitle(citation.title);
  return (
    <button
      type="button"
      className={`citation${paper ? " paper" : ""}`}
      onClick={() => onOpen(citation)}
      title={`${label}${citation.year ? ` · ${citation.year}` : ""}${citation.doi ? ` · doi:${citation.doi}` : ""}`}
    >
      <span className="icon">{paper ? <IconPaper /> : <IconBook />}</span>
      <span className="label">
        [{citation.n}] {label}
        {citation.year ? ` · ${citation.year}` : ""}
      </span>
      {paper && <span className="kind">外部</span>}
    </button>
  );
}

export function CitationList({ citations, onOpen }: { citations: Citation[]; onOpen: (citation: Citation) => void }) {
  const unique = [...new Map(citations.map((item) => [item.n, item])).values()].sort((a, b) => a.n - b.n);
  if (!unique.length) return null;
  return (
    <div className="citations">
      {unique.map((citation) => (
        <CitationChip key={citation.n} citation={citation} onOpen={onOpen} />
      ))}
    </div>
  );
}
