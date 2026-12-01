import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { AdminOverview, AdminUserRow, InviteRow } from "../lib/types";

function when(ts: number | null | undefined): string {
  if (!ts) return "—";
  return new Date(ts * 1000).toLocaleString("zh-CN", { hour12: false });
}

export function AdminPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<"users" | "invites" | "queue">("users");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [maxUses, setMaxUses] = useState(100);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const isAdmin = user?.role === "admin";

  const load = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [ov, inv] = await Promise.all([api.adminOverview(), api.adminInvites()]);
      setOverview(ov);
      setInvites(inv.invites);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "加载失败");
    }
  }, [isAdmin]);

  const loadUsers = useCallback(async (value: string) => {
    if (!isAdmin) return;
    try {
      const out = await api.adminUsers(value);
      setUsers(out.users);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "加载失败");
    }
  }, [isAdmin]);

  useEffect(() => {
    void load();
    void loadUsers("");
  }, [load, loadUsers]);

  useEffect(() => {
    if (!isAdmin) return;
    const timer = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(timer);
  }, [isAdmin, load]);

  const queue = overview?.queue;

  const cards = useMemo(
    () => [
      { label: "注册账号", value: overview?.users.total ?? 0, hint: `今日新增 ${overview?.users.registered_today ?? 0}` },
      { label: "在用账号", value: overview?.users.active ?? 0, hint: `已停用 ${overview?.users.disabled ?? 0}` },
      { label: "有效邀请码", value: overview?.invites.active ?? 0, hint: `累计邀请 ${overview?.invites.used ?? 0} 人` },
      { label: "当前并发", value: `${queue?.active ?? 0}/${queue?.limit ?? 0}`, hint: `排队 ${queue?.waiting ?? 0} 人` },
    ],
    [overview, queue],
  );

  async function toggleUser(row: AdminUserRow) {
    const disabling = row.status === "active";
    if (disabling && !window.confirm(`停用 ${row.username || row.email}？该账号会立即退出登录。`)) return;
    const reason = disabling ? window.prompt("停用原因（可选）", "") ?? "" : "";
    setBusy(true);
    setError("");
    try {
      await api.adminSetStatus(row.id, disabling ? "disabled" : "active", reason);
      await loadUsers(query);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function createInvite() {
    setBusy(true);
    setError("");
    try {
      await api.adminCreateInvite(note.trim(), maxUses);
      setNote("");
      await load();
      setTab("invites");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(row: InviteRow) {
    if (!window.confirm(`撤销邀请码 ${row.code}？未使用的名额将作废。`)) return;
    try {
      await api.adminRevokeInvite(row.id);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "撤销失败");
    }
  }

  if (!isAdmin) {
    return (
      <div className="page-pad">
        <div className="page-inner">
          <h2 className="page-title">需要管理员权限</h2>
          <p className="page-lede">请使用管理员账号登录后再访问管理后台。</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-pad">
      <div className="page-inner">
        <h2 className="page-title">管理后台</h2>
        <p className="page-lede">分配准入、停用账号、生成邀请码并监控实时排队。</p>

        <div className="stat-grid" style={{ marginBottom: 18 }}>
          {cards.map((card) => (
            <div className="card stat" key={card.label}>
              <span>{card.label}</span>
              <strong>{card.value}</strong>
              <em>{card.hint}</em>
            </div>
          ))}
        </div>

        <div className="tabs" style={{ maxWidth: 420 }}>
          <button type="button" className={tab === "users" ? "active" : ""} onClick={() => setTab("users")}>
            用户
          </button>
          <button type="button" className={tab === "invites" ? "active" : ""} onClick={() => setTab("invites")}>
            邀请码
          </button>
          <button type="button" className={tab === "queue" ? "active" : ""} onClick={() => setTab("queue")}>
            排队监控
          </button>
        </div>

        {error && <p className="error" role="alert">{error}</p>}

        {tab === "users" && (
          <div className="card">
            <div className="row between" style={{ marginBottom: 10 }}>
              <strong>账号列表</strong>
              <div className="row">
                <input
                  className="search-input"
                  value={query}
                  placeholder="搜索邮箱 / 用户名"
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void loadUsers(query);
                  }}
                />
                <button className="btn" type="button" onClick={() => void loadUsers(query)}>
                  搜索
                </button>
              </div>
            </div>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>账号</th>
                  <th>角色</th>
                  <th>状态</th>
                  <th>邀请码</th>
                  <th>注册时间</th>
                  <th>最近登录</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.username || row.email}</strong>
                      <div className="mono">{row.username ? row.email : row.display_name}</div>
                    </td>
                    <td>{row.role === "admin" ? "管理员" : "用户"}</td>
                    <td>
                      {row.status === "active" ? (
                        "正常"
                      ) : (
                        <span style={{ color: "var(--danger)" }}>已停用{row.disabled_reason ? `：${row.disabled_reason}` : ""}</span>
                      )}
                    </td>
                    <td className="mono">{row.invite_code || "—"}</td>
                    <td className="mono">{when(row.created_at)}</td>
                    <td className="mono">{when(row.last_login_at)}</td>
                    <td>
                      {row.role === "admin" ? (
                        <span className="mono">—</span>
                      ) : (
                        <button className={`btn${row.status === "active" ? " danger" : ""}`} type="button" disabled={busy} onClick={() => void toggleUser(row)}>
                          {row.status === "active" ? "停用" : "恢复"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {users.length === 0 && (
                  <tr>
                    <td colSpan={7} className="mono">
                      没有匹配的账号
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === "invites" && (
          <>
            <div className="card">
              <strong>生成邀请码</strong>
              <div className="row" style={{ marginTop: 10, flexWrap: "wrap" }}>
                <input
                  className="search-input"
                  value={note}
                  placeholder="备注（可选）"
                  onChange={(event) => setNote(event.target.value)}
                />
                <label className="row" style={{ gap: 6, fontSize: 12, color: "var(--ink-soft)" }}>
                  可注册人数
                  <input
                    className="search-input"
                    style={{ width: 90 }}
                    type="number"
                    min={1}
                    max={10000}
                    value={maxUses}
                    onChange={(event) => setMaxUses(Number(event.target.value) || 1)}
                  />
                </label>
                <button className="btn primary" type="button" disabled={busy} onClick={() => void createInvite()}>
                  生成
                </button>
              </div>
              <p className="mono" style={{ marginTop: 8 }}>
                一个邀请码默认允许 {overview?.invites.max_uses ?? 100} 人注册；用尽后注册会提示“该邀请码已失效”。
              </p>
            </div>

            <div className="card">
              <strong>邀请码</strong>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>邀请码</th>
                    <th>备注</th>
                    <th>已用 / 上限</th>
                    <th>状态</th>
                    <th>创建</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {invites.map((row) => (
                    <tr key={row.id}>
                      <td className="mono" style={{ fontSize: 13 }}>
                        <strong>{row.code}</strong>
                      </td>
                      <td>{row.note || "—"}</td>
                      <td>
                        {row.used_count} / {row.max_uses}
                      </td>
                      <td>
                        {!row.active ? (
                          <span style={{ color: "var(--ink-soft)" }}>已撤销</span>
                        ) : row.remaining === 0 ? (
                          <span style={{ color: "var(--danger)" }}>已失效</span>
                        ) : (
                          <span style={{ color: "var(--signal-green)" }}>可用</span>
                        )}
                      </td>
                      <td className="mono">{when(row.created_at)}</td>
                      <td>
                        <div className="btn-row">
                          <button
                            className="btn"
                            type="button"
                            onClick={() => void navigator.clipboard?.writeText(row.code)}
                          >
                            复制
                          </button>
                          <button className="btn danger" type="button" disabled={!row.active} onClick={() => void revoke(row)}>
                            撤销
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {invites.length === 0 && (
                    <tr>
                      <td colSpan={6} className="mono">
                        还没有邀请码
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === "queue" && (
          <div className="card">
            <strong>实时排队</strong>
            <p className="mono" style={{ marginTop: 6 }}>
              每 4 秒刷新一次。超过容量时新请求会直接返回“系统繁忙，请稍后再试”。
            </p>
            <div className="stat-grid" style={{ marginTop: 14 }}>
              <div className="card stat">
                <span>正在回答</span>
                <strong>{queue?.active ?? 0}</strong>
                <em>并发上限 {queue?.limit ?? 0}</em>
              </div>
              <div className="card stat">
                <span>排队中</span>
                <strong>{queue?.waiting ?? 0}</strong>
                <em>队列容量 {queue?.queue_size ?? 0}</em>
              </div>
              <div className="card stat">
                <span>累计受理</span>
                <strong>{queue?.served ?? 0}</strong>
                <em>含排队后执行</em>
              </div>
              <div className="card stat">
                <span>繁忙拒绝</span>
                <strong>{queue?.rejected ?? 0}</strong>
                <em>容量已满</em>
              </div>
            </div>
            <div className="mono" style={{ marginTop: 12 }}>
              总容量 {queue?.capacity ?? 0} = 并发 {queue?.limit ?? 0} + 队列 {queue?.queue_size ?? 0}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
