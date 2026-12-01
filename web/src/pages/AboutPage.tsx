import { useSite } from "../lib/site";
import { Link } from "../lib/router";

export function AboutPage() {
  const { config } = useSite();
  const name = config?.desktop_name || "Desktop";
  const days = config?.retention_days ?? 7;

  const rows = [
    {
      title: "知识库",
      body: `共享 ${name} 同一套科研文献库（约 4,911 篇、6.3 万片段）。Web 版只做只读检索：不写入、不解析、不管理知识库。`,
    },
    {
      title: "检索与引用",
      body: "一次提问先检索证据，再由模型基于证据作答。回答中的 [1][2] 都对应真实片段，点开可以看原文、DOI 与匹配度；证据不足时会明确说明“没有足够证据”，不会编造文献。",
    },
    {
      title: "外部学术库",
      body: "除自有知识库外，还可以调用 OpenAlex、Crossref、Europe PMC、PubMed 等开放学术数据库补充外部文献；外部文献会在引用后标注“外部学术库”，与知识库证据区分。",
    },
    {
      title: "问答内核",
      body: "服务端运行一个受限问答会话：只加载“知识库检索”和“外部学术库检索”两个工具，没有 Shell、没有文件读写、没有工作区，也没有可执行代码的入口。",
    },
    {
      title: "数据边界",
      body: `Web 与 ${name} 是两个独立产品：独立账号、独立数据库、独立运行环境。会话、引用和图片只保留 ${days} 天，到期自动删除。`,
    },
  ];

  return (
    <div className="page-pad">
      <div className="page-inner">
        <h2 className="page-title">把科研文献变成可核查的回答</h2>
        <p className="page-lede">
          这是一个独立的公众科研知识问答服务。它不做通用智能体，不提供执行环境，
          只做一件事：基于真实文献，给出带引用的回答。
        </p>

        <div className="facts">
          <div className="fact">
            <strong>4,911</strong>
            <span>篇科研文献</span>
          </div>
          <div className="fact">
            <strong>63,788</strong>
            <span>个可检索片段</span>
          </div>
          <div className="fact">
            <strong>2</strong>
            <span>个检索工具</span>
          </div>
          <div className="fact">
            <strong>{days} 天</strong>
            <span>会话自动删除</span>
          </div>
        </div>

        <div className="prose">
          {rows.map((row) => (
            <div className="card" key={row.title}>
              <h3 style={{ margin: 0 }}>{row.title}</h3>
              <p>{row.body}</p>
            </div>
          ))}
        </div>

        <div className="btn-row" style={{ marginTop: 22 }}>
          <Link to="/" className="btn primary">
            开始提问
          </Link>
          <Link to="/desktop" className="btn">
            下载 {name}
          </Link>
          <Link to="/privacy" className="btn ghost">
            隐私政策
          </Link>
        </div>
      </div>
    </div>
  );
}
