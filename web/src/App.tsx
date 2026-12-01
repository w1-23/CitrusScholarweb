import { useEffect, useState } from "react";

import { useAuth } from "./lib/auth";
import { useConversations } from "./lib/conversations";
import { Link, navigate, usePath } from "./lib/router";
import { useSite } from "./lib/site";
import { ChatPage } from "./pages/ChatPage";
import { LoginPage } from "./pages/LoginPage";
import { DesktopPage } from "./pages/DesktopPage";
import { AboutPage } from "./pages/AboutPage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { AdminPage } from "./pages/AdminPage";
import { IconAdmin, IconChat, IconDownload, IconInfo, IconShield, IconTrash } from "./components/Icons";

const NAV = [
  { to: "/", label: "在线问答", title: "在线问答", icon: IconChat },
  { to: "/desktop", label: "Desktop 下载", title: "Desktop 下载", icon: IconDownload },
  { to: "/about", label: "产品介绍", title: "产品介绍", icon: IconInfo },
  { to: "/privacy", label: "隐私政策", title: "隐私政策", icon: IconShield },
  { to: "/admin", label: "管理后台", title: "管理后台", icon: IconAdmin, adminOnly: true },
];

function Sidebar({ className = "", onNavigate }: { className?: string; onNavigate?: () => void }) {
  const { user, quota, signOut } = useAuth();
  const { config } = useSite();
  const path = usePath();
  const { conversations, activeId, setActiveId, newChat, removeAll } = useConversations();

  const openConversation = (id: string) => {
    setActiveId(id);
    if (path !== "/") navigate("/");
    onNavigate?.();
  };

  const startNew = () => {
    newChat();
    if (path !== "/") navigate("/");
    onNavigate?.();
  };

  return (
    <aside className={`sidebar${className ? ` ${className}` : ""}`}>
      <div className="brand">
        <img className="brand-logo" src="/logo.png" alt="" width={34} height={34} />
        <div>
          <h1>{config?.product_name || config?.desktop_name || "科研知识问答"}</h1>
          <span>Web · 科研知识问答</span>
        </div>
      </div>

      <button type="button" className="new-chat" onClick={startNew}>
        + 新建对话
      </button>

      <div className="side-nav">
        {NAV.filter((item) => !item.adminOnly || user?.role === "admin").map((item) => (
          <Link key={item.to} to={item.to} className={`nav-item${path === item.to ? " active" : ""}`} onClick={onNavigate}>
            <item.icon /> {item.label}
          </Link>
        ))}
      </div>

      {path === "/" && user && (
        <>
          <div className="section-label">最近对话</div>
          <div className="convo-list">
            {conversations.length === 0 && <div className="section-label" style={{ textTransform: "none" }}>还没有对话</div>}
            {conversations.map((row) => (
              <button
                type="button"
                key={row.id}
                className={`convo${row.id === activeId ? " active" : ""}`}
                onClick={() => openConversation(row.id)}
              >
                <strong>{row.title}</strong>
                <span>
                  {row.message_count} 条 · 保留 {config?.retention_days ?? 7} 天
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="side-footer">
        {user ? (
          <>
            <div className="user-chip">
              <span className="dot" />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user.email}</span>
            </div>
            {quota?.limit ? (
              <div className="section-label" style={{ textTransform: "none" }}>
                今日剩余 {quota.remaining} / {quota.limit} 次对话
              </div>
            ) : null}
            <div className="side-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  if (!window.confirm("删除全部对话？所有问答内容会立即永久删除。")) return;
                  void removeAll();
                }}
                disabled={!conversations.length}
              >
                <IconTrash size={12} /> 清空
              </button>
              <button type="button" className="btn" onClick={signOut}>
                退出
              </button>
            </div>
          </>
        ) : (
          <Link to="/login" className="btn primary" style={{ textAlign: "center" }}>
            登录 / 注册
          </Link>
        )}
        <div className="section-label" style={{ textTransform: "none", textAlign: "center" }}>
          账号与 {config?.desktop_name || "Desktop"} 独立
        </div>
      </div>
    </aside>
  );
}

function Topbar({ title, onMenu }: { title: string; onMenu: () => void }) {
  const { config } = useSite();
  const { user, quota } = useAuth();
  return (
    <div className="topbar">
      <button type="button" className="menu-btn" aria-label="打开菜单" onClick={onMenu}>
        <span />
        <span />
        <span />
      </button>
      <img className="topbar-logo" src="/logo.png" alt="" width={26} height={26} />
      <h2>{title}</h2>
      {user && quota?.limit ? (
        <span className={`pill${quota.remaining === 0 ? " pill-warn" : ""}`}>今日剩余 {quota.remaining} 次对话</span>
      ) : null}
      <span className="pill">保留 {config?.retention_days ?? 7} 天</span>
      {config?.knowledge_enabled === false ? <span className="pill">知识库未接通</span> : null}
    </div>
  );
}

export default function App() {
  const path = usePath();
  const [menuOpen, setMenuOpen] = useState(false);
  const { config } = useSite();
  const desktopName = config?.desktop_name || "Desktop";
  const productName = config?.product_name || config?.desktop_name || "科研知识问答";

  useEffect(() => {
    document.title = `${productName} Web · 科研知识问答`;
  }, [productName]);

  const nav = NAV.find((item) => item.to === path);
  const title =
    path === "/"
      ? "在线问答"
      : path === "/login"
        ? "登录 / 注册"
        : path === "/desktop"
          ? `${desktopName} Desktop`
          : nav?.title ?? "科研知识问答";

  const body = (() => {
    switch (path) {
      case "/":
        return <ChatPage />;
      case "/login":
        return <LoginPage />;
      case "/desktop":
        return <DesktopPage />;
      case "/about":
        return <AboutPage />;
      case "/privacy":
        return <PrivacyPage />;
      case "/admin":
        return <AdminPage />;
      default:
        return (
          <div className="main-scroll">
            <div className="page-pad">
              <div className="page-inner">
                <h2 className="page-title">页面不存在</h2>
                <p className="page-lede">这个地址没有对应的页面。</p>
                <Link to="/" className="btn primary">
                  返回问答
                </Link>
              </div>
            </div>
          </div>
        );
    }
  })();

  if (path === "/login") {
    return (
      <div className="shell" style={{ gridTemplateColumns: "1fr" }}>
        <main className="main">{body}</main>
      </div>
    );
  }

  return (
    <div className="shell">
      <Sidebar className={menuOpen ? "mobile-open" : ""} onNavigate={() => setMenuOpen(false)} />
      {menuOpen && <div className="mobile-scrim" onClick={() => setMenuOpen(false)} />}
      <main className="main">
        <Topbar title={title} onMenu={() => setMenuOpen(true)} />
        {path === "/" ? <div className="main-body chat-body">{body}</div> : <div className="main-scroll">{body}</div>}
      </main>
    </div>
  );
}
