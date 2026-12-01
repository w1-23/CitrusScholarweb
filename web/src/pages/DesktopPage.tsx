import { useSite } from "../lib/site";
import { Link } from "../lib/router";

const PLATFORM: Record<string, { name: string; note: string }> = {
  windows: { name: "Windows", note: "Windows 10/11 · x64 安装包" },
  macos: { name: "macOS", note: "Apple Silicon / Intel" },
  linux: { name: "Linux", note: "x86_64 · AppImage" },
};

function size(bytes: number): string {
  if (!bytes) return "—";
  const mb = bytes / 1024 / 1024;
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(0)} MB`;
}

export function DesktopPage() {
  const { downloads, config } = useSite();
  const name = config?.desktop_name || "Desktop";

  return (
    <div className="page-pad">
      <div className="page-inner">
        <h2 className="page-title">{name}</h2>
        <p className="page-lede">
          面向深度科研工作的本地智能体：完整 Agent 内核、Skills、工作区、文件处理与科研绘图。
          它和网页版是两个独立产品——账号、数据、运行环境都各自独立，只有授权的科研知识库是共享的。
        </p>

        <div className="badge-row">
          <span className="pill">完整科研智能体</span>
          <span className="pill">本地工作区</span>
          <span className="pill">Skills / 绘图</span>
          <span className="pill">独立账号</span>
        </div>

        <div className="dl-grid">
          {Object.entries(PLATFORM).map(([platform, meta]) => {
            const row = downloads.find((item) => item.platform === platform);
            return (
              <article className="dl-card" key={platform}>
                <h3>
                  {meta.name}
                  {row?.version ? <span className="pill">v{row.version}</span> : null}
                </h3>
                <p>{meta.note}</p>
                {row ? (
                  <>
                    <a className="btn primary" href={row.url} download>
                      下载 {size(row.bytes)}
                    </a>
                    <span className="sha">SHA256 · {row.sha256.slice(0, 20)}…</span>
                  </>
                ) : (
                  <button className="btn" type="button" disabled>
                    暂未发布
                  </button>
                )}
              </article>
            );
          })}
        </div>

        <h2 className="page-title" style={{ fontSize: 18, marginTop: 8 }}>
          Web 与 {name} 有什么不同
        </h2>
        <table className="table">
          <thead>
            <tr>
              <th>能力</th>
              <th>{name} Web</th>
              <th>{name}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>科研知识问答</td>
              <td>有（知识库 + 外部学术库）</td>
              <td>有</td>
            </tr>
            <tr>
              <td>引用回看</td>
              <td>有</td>
              <td>有</td>
            </tr>
            <tr>
              <td>图片提问</td>
              <td>有（随会话 7 天删除）</td>
              <td>有</td>
            </tr>
            <tr>
              <td>本地文件 / 工作区</td>
              <td>无</td>
              <td>有</td>
            </tr>
            <tr>
              <td>Shell / 执行环境</td>
              <td>无</td>
              <td>有（受权限闸门限制）</td>
            </tr>
            <tr>
              <td>科研 Skills / 绘图</td>
              <td>无</td>
              <td>有</td>
            </tr>
            <tr>
              <td>账号体系</td>
              <td>独立 Web 账号</td>
              <td>独立 Desktop 账号</td>
            </tr>
          </tbody>
        </table>

        <div className="btn-row" style={{ marginTop: 22 }}>
          <Link to="/" className="btn primary">
            去网页版提问
          </Link>
          <Link to="/about" className="btn">
            了解技术与隐私
          </Link>
        </div>
      </div>
    </div>
  );
}
