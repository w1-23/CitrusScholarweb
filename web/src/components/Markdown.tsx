import DOMPurify from "dompurify";
import { marked } from "marked";

marked.setOptions({ breaks: true, gfm: true });

/** Render assistant Markdown; `[n]` markers become clickable citation chips. */
export function Markdown({ text, onCite }: { text: string; onCite: (index: number) => void }) {
  const html = DOMPurify.sanitize(marked.parse(text || "") as string, {
    ALLOWED_URI_REGEXP: /^(?:https?|mailto):/i,
  }).replace(/\[(\d+)\]/g, '<button type="button" class="cite-ref" data-cite="$1" aria-label="查看引用 $1">[$1]</button>');

  return (
    <div
      className="bubble markdown"
      onClick={(event) => {
        const target = event.target as HTMLElement;
        const cite = target.closest("[data-cite]") as HTMLElement | null;
        if (cite) {
          event.preventDefault();
          onCite(Number(cite.dataset.cite));
        }
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
