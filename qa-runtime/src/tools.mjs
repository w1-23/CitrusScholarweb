import { Type } from "typebox";

import { config } from "./config.mjs";

const KNOWLEDGE_CAP = 3;
const ACADEMIC_CAP = 2;

/**
 * Per-turn citation registry. Both tools share it, so `[n]` is unique inside one
 * answer even when the model searches the library and the scholarly databases.
 */
export class TurnState {
  constructor() {
    this.rows = [];
    this.index = new Map();
    this.knowledgeCalls = 0;
    this.academicCalls = 0;
  }

  add(item) {
    const key = (item.doi || item.title || "").toLowerCase().trim();
    if (key && this.index.has(key)) {
      return this.index.get(key);
    }
    const row = { ...item, n: this.rows.length + 1 };
    this.rows.push(row);
    if (key) this.index.set(key, row);
    return row;
  }

  all() {
    return this.rows;
  }
}

async function postJson(pathname, body) {
  const response = await fetch(`${config.apiBase}${pathname}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Web-Internal-Token": config.internalToken,
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error?.message || `内部接口 ${pathname} 返回 ${response.status}`;
    throw new Error(message);
  }
  return payload;
}

function evidenceBlock(rows) {
  if (!rows.length) return "（没有检索到相关证据）";
  return rows
    .map((row) => {
      const meta = [row.year ? String(row.year) : "", row.section, row.doi ? `doi:${row.doi}` : "", row.kind === "paper" ? (row.source || "外部学术库") : "知识库"]
        .filter(Boolean)
        .join(" · ");
      return `[${row.n}] ${row.title}${meta ? `\n    ${meta}` : ""}\n    ${String(row.text || "").slice(0, 900)}`;
    })
    .join("\n\n");
}

/**
 * Two tools, nothing else. No shell, no file access, no skills, no web scraping.
 */
export function createTools(getTurn) {
  const knowledge = {
    name: "knowledge_search",
    label: "科研知识库检索",
    description:
      "在 PiScholar 科研知识库（共享只读）中检索文献证据。结果按 [1][2] 编号返回标题、年份、DOI 与原文片段。中文问题也可直接检索。",
    promptSnippet: "knowledge_search(query): 在共享科研知识库中检索文献证据。",
    promptGuidelines: [
      "回答知识性问题前先调用 knowledge_search；引用只能使用它返回的编号。",
      "同一轮最多检索 3 次，每次 limit 不超过 8。",
    ],
    parameters: Type.Object({
      query: Type.String({ description: "检索式，可以是中文问题或英文关键词组合" }),
      limit: Type.Optional(Type.Number({ minimum: 1, maximum: 8, description: "返回条数，默认 6" })),
    }),
    async execute(_toolCallId, params) {
      const turn = getTurn();
      if (!turn) return { content: [{ type: "text", text: "当前没有进行中的问答轮次。" }], details: { citations: [] } };
      if (turn.knowledgeCalls >= KNOWLEDGE_CAP) {
        return {
          content: [{ type: "text", text: "本轮知识库检索次数已达上限，请基于已有证据作答。" }],
          details: { citations: [] },
        };
      }
      turn.knowledgeCalls += 1;
      const query = String(params?.query || "").trim().slice(0, 500);
      if (!query) return { content: [{ type: "text", text: "检索词为空。" }], details: { citations: [] } };
      try {
        const payload = await postJson("/internal/knowledge/search", {
          query,
          limit: Math.max(1, Math.min(Number(params?.limit) || 6, 8)),
        });
        const rows = (payload.results || []).map((item) =>
          turn.add({
            kind: "library",
            source_id: item.source_id,
            chunk_id: item.chunk_id,
            title: item.title || "知识库文献",
            section: item.section || "",
            doi: item.doi || "",
            year: item.year ?? null,
            score: item.score ?? 0,
            text: item.text || "",
            url: item.url || "",
          })
        );
        const fresh = rows.filter(Boolean);
        return {
          content: [
            {
              type: "text",
              text: `检索式：${query}\n\n${evidenceBlock(fresh)}\n\n引用时写 [n]，不要输出任何内部 ID。`,
            },
          ],
          details: { citations: fresh },
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: `知识库检索失败：${error instanceof Error ? error.message : "未知错误"}。请如实告知用户本次未能检索。` }],
          details: { citations: [] },
        };
      }
    },
  };

  const academic = {
    name: "academic_search",
    label: "外部学术库检索",
    description:
      "检索开放学术数据库（OpenAlex / Crossref / Europe PMC / PubMed）补充外部文献。返回标题、作者、年份、DOI 与摘要片段。",
    promptSnippet: "academic_search(query): 检索外部开放学术数据库补充文献。",
    promptGuidelines: [
      "知识库证据不足或需要更新文献时调用；同一轮最多 2 次。",
      "外部文献要标注“（外部学术库）”，不要与知识库证据混为一谈。",
    ],
    parameters: Type.Object({
      query: Type.String({ description: "英文检索式效果更好，例如 citrus Huanglongbing detection" }),
      limit: Type.Optional(Type.Number({ minimum: 1, maximum: 8, description: "返回条数，默认 6" })),
    }),
    async execute(_toolCallId, params) {
      const turn = getTurn();
      if (!turn) return { content: [{ type: "text", text: "当前没有进行中的问答轮次。" }], details: { citations: [] } };
      if (turn.academicCalls >= ACADEMIC_CAP) {
        return {
          content: [{ type: "text", text: "本轮外部学术库检索次数已达上限，请基于已有证据作答。" }],
          details: { citations: [] },
        };
      }
      turn.academicCalls += 1;
      const query = String(params?.query || "").trim().slice(0, 500);
      if (!query) return { content: [{ type: "text", text: "检索词为空。" }], details: { citations: [] } };
      try {
        const payload = await postJson("/internal/academic/search", {
          query,
          limit: Math.max(1, Math.min(Number(params?.limit) || 6, 8)),
        });
        const rows = (payload.results || []).map((item) =>
          turn.add({
            kind: "paper",
            title: item.title || "外部文献",
            section: item.authors || "",
            doi: item.doi || "",
            year: item.year ?? null,
            score: 0,
            text: item.abstract || "",
            url: item.url || "",
            source: item.source || "外部学术库",
          })
        );
        const fresh = rows.filter(Boolean);
        return {
          content: [
            {
              type: "text",
              text: `检索式：${query}\n\n${evidenceBlock(fresh)}\n\n外部文献引用后注明“（外部学术库）”。`,
            },
          ],
          details: { citations: fresh },
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: `外部学术库检索失败：${error instanceof Error ? error.message : "未知错误"}。可继续基于知识库证据作答。` }],
          details: { citations: [] },
        };
      }
    },
  };

  return [knowledge, academic];
}

export const TOOL_NAMES = ["knowledge_search", "academic_search"];
