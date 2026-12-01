import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { navigate } from "../lib/router";
import { useSite } from "../lib/site";

export function LoginPage() {
  const { signIn, user } = useAuth();
  const { config } = useSite();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    if (user) navigate("/");
  }, [user]);

  useEffect(() => {
    if (!sent) return;
    const timer = window.setInterval(() => setSent((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [sent]);

  async function sendCode() {
    setError("");
    try {
      await api.sendCode(email.trim());
      setSent(60);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "验证码发送失败");
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const out =
        mode === "login"
          ? await api.login(email.trim(), password)
          : await api.register(email.trim(), password, code.trim(), invite.trim());
      signIn(out.token, out.user, out.quota);
      navigate("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  const needCode = mode === "register" && config?.email_verification;
  const needInvite = mode === "register" && config?.registration_mode === "invite";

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
        <p>基于专业科研文献，提供可追溯、有依据的回答。账号独立于 Desktop 产品。</p>

        <div className="tabs">
          <button type="button" className={mode === "login" ? "active" : ""} onClick={() => { setMode("login"); setError(""); }}>
            登录
          </button>
          <button type="button" className={mode === "register" ? "active" : ""} onClick={() => { setMode("register"); setError(""); }}>
            注册
          </button>
        </div>

        <div className="field">
          <label htmlFor="login-email">邮箱</label>
          <input
            id="login-email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            required
          />
        </div>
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

        {needCode && (
          <div className="field">
            <label htmlFor="login-code">邮箱验证码</label>
            <div className="row">
              <input
                id="login-code"
                style={{ flex: 1 }}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="6 位数字"
                inputMode="numeric"
              />
              <button type="button" className="btn" onClick={() => void sendCode()} disabled={!email.trim() || sent > 0}>
                {sent > 0 ? `${sent}s` : "发送验证码"}
              </button>
            </div>
          </div>
        )}

        {needInvite && (
          <div className="field">
            <label htmlFor="login-invite">邀请码</label>
            <input id="login-invite" value={invite} onChange={(event) => setInvite(event.target.value)} placeholder="联系管理员获取" />
          </div>
        )}

        {error && <p className="error" role="alert">{error}</p>}

        <button type="submit" className="btn primary" style={{ width: "100%" }} disabled={busy || !email.trim() || password.length < 8}>
          {busy ? "请稍候…" : mode === "login" ? "登录" : "注册并进入"}
        </button>

        <p style={{ fontSize: 11.5, textAlign: "center", margin: "2px 0 0" }}>
          会话保留 {config?.retention_days ?? 7} 天，到期自动删除；图片随会话一并删除。
        </p>
      </form>
    </div>
  );
}
