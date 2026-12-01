import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { navigate } from "../lib/router";
import { useSite } from "../lib/site";

export function LoginPage() {
  const { signIn, user } = useAuth();
  const { config } = useSite();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (user) navigate("/");
  }, [user]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const out =
        mode === "login"
          ? await api.login(identifier.trim(), password)
          : await api.register(email.trim(), password, invite.trim(), username.trim());
      signIn(out.token, out.user, out.quota);
      navigate("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  const inviteRequired = config?.invite_required ?? config?.registration_mode === "invite";
  const canSubmit =
    mode === "login"
      ? Boolean(identifier.trim()) && password.length >= 8
      : Boolean(email.trim()) && password.length >= 8 && (!inviteRequired || Boolean(invite.trim()));

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="brand" style={{ padding: "0 0 10px" }}>
          <img className="brand-logo" src="/logo.png" alt="" width={36} height={36} />
          <div>
            <h1 style={{ fontSize: 18 }}>{config?.product_name || "科研知识问答"} Web</h1>
            <span>独立科研知识问答服务</span>
          </div>
        </div>
        <p>基于专业科研文献，提供可追溯、有依据的回答。账号独立于 Desktop 产品，采用邀请注册。</p>

        <div className="tabs">
          <button type="button" className={mode === "login" ? "active" : ""} onClick={() => { setMode("login"); setError(""); }}>
            登录
          </button>
          <button type="button" className={mode === "register" ? "active" : ""} onClick={() => { setMode("register"); setError(""); }}>
            邀请注册
          </button>
        </div>

        {mode === "login" ? (
          <div className="field">
            <label htmlFor="login-identifier">邮箱或用户名</label>
            <input
              id="login-identifier"
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder="you@example.com 或 admin"
              required
            />
          </div>
        ) : (
          <>
            <div className="field">
              <label htmlFor="reg-email">邮箱</label>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="reg-username">用户名（可选，用于登录）</label>
              <input
                id="reg-username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="3–32 位字母、数字或 . _ -"
              />
            </div>
            <div className="field">
              <label htmlFor="reg-invite">邀请码</label>
              <input
                id="reg-invite"
                value={invite}
                onChange={(event) => setInvite(event.target.value.toUpperCase())}
                placeholder="CS-XXXX-XXXX"
                required={inviteRequired}
              />
              <span style={{ fontSize: 11, color: "var(--ink-soft)" }}>
                由管理员分配；一个邀请码可注册 {config?.invite_max_uses ?? 100} 人，用尽后自动失效。
              </span>
            </div>
          </>
        )}

        <div className="field">
          <label htmlFor="login-password">密码</label>
          <input
            id="login-password"
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={mode === "register" ? "至少 8 位" : ""}
            minLength={8}
            required
          />
        </div>

        {error && <p className="error" role="alert">{error}</p>}

        <button type="submit" className="btn primary" style={{ width: "100%" }} disabled={busy || !canSubmit}>
          {busy ? "请稍候…" : mode === "login" ? "登录" : "注册并进入"}
        </button>

        <p style={{ fontSize: 11.5, textAlign: "center", margin: "2px 0 0" }}>
          会话保留 {config?.retention_days ?? 7} 天，到期自动删除；图片随会话一并删除。
        </p>
      </form>
    </div>
  );
}
