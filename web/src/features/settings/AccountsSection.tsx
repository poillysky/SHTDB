'use client'

import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, KeyRound, LogOut, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import { useOverlay } from '@/components/overlay/OverlayContext'
import { AppCenterModal } from '@/components/ui/AppCenterModal'
import { Toggle } from '@/components/ui/Toggle'
import { api } from '@/lib/api/client'
import { createUser, deleteUser, fetchUsers, updateUser } from '@/lib/api/users'
import { useAuth } from '@/providers/AuthProvider'
import type { AuthRole, ManagedUser } from '@/lib/api/types'
import { cn } from '@/lib/utils'
import { formatTime } from '@/features/resources/format'

interface EditorState {
  mode: 'create' | 'edit'
  user?: ManagedUser
}

export function AccountsSection() {
  const { username, logout } = useAuth()
  const { toast } = useOverlay()
  const [users, setUsers] = useState<ManagedUser[]>([])
  const [roles, setRoles] = useState<AuthRole[]>([])
  const [loading, setLoading] = useState(true)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [removing, setRemoving] = useState<ManagedUser | null>(null)
  const [busy, setBusy] = useState(false)
  const [editingSelf, setEditingSelf] = useState(false)
  const [selfName, setSelfName] = useState(username)
  const [selfPass, setSelfPass] = useState('')
  const [selfPass2, setSelfPass2] = useState('')
  const [selfBusy, setSelfBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const out = await fetchUsers()
      setUsers(out.users)
      setRoles(out.roles)
    } catch (e) {
      toast(e instanceof Error ? e.message : '读取用户失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    // 读取用户列表属于 effect 的正当用途
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  async function toggleActive(user: ManagedUser, next: boolean): Promise<void> {
    try {
      await updateUser(user.id, { is_active: next })
      setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, is_active: next } : u)))
      toast(next ? '账号已启用' : '账号已停用', 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : '操作失败', 'error')
    }
  }

  async function remove(): Promise<void> {
    if (!removing) return
    setBusy(true)
    try {
      await deleteUser(removing.id)
      setUsers((prev) => prev.filter((u) => u.id !== removing.id))
      toast('账号已删除', 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : '删除失败', 'error')
    } finally {
      setBusy(false)
      setRemoving(null)
    }
  }

  async function saveSelfCredentials(): Promise<void> {
    if (selfBusy) return
    if (!selfName.trim()) {
      toast('请输入用户名', 'warn')
      return
    }
    if (selfPass.length < 6 || !/[A-Za-z]/.test(selfPass) || !/\d/.test(selfPass)) {
      toast('密码至少 6 位，且同时含字母和数字', 'warn')
      return
    }
    if (selfPass !== selfPass2) {
      toast('两次输入的密码不一致', 'warn')
      return
    }
    setSelfBusy(true)
    try {
      await api.authUpdateCredentials(selfName.trim(), selfPass)
      toast('凭据已更新，请重新登录', 'success')
      await logout()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSelfBusy(false)
    }
  }

  const roleLabel = (name: string) => roles.find((r) => r.name === name)?.label ?? name

  return (
    <div className="flex flex-col gap-5 pb-8 pt-2">
      <div className="relative overflow-hidden rounded-[20px] border border-white/60 bg-gradient-to-br from-[#eaf4ff] via-[#f5f9ff] to-white p-4 shadow-[0_12px_30px_-16px_rgba(0,122,255,0.35)] dark:border-white/5 dark:from-[#1b2433] dark:via-[#151c28] dark:to-[#10151f]">
        <span className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-[var(--brand)]/10 blur-2xl" />
        <div className="relative flex items-center gap-4">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5ac8fa] to-[var(--brand)] text-[24px] font-semibold text-white shadow-[0_8px_20px_rgba(0,122,255,0.3)] ring-4 ring-white/70 dark:ring-white/10">
            {(username || 'S').slice(0, 1).toUpperCase()}
          </span>
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
            <div className="flex min-w-0 max-w-full items-center gap-2">
              <span className="truncate text-[20px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
                {username || '未设置用户名'}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--brand)]/12 px-2 py-0.5 text-[11px] font-medium text-[var(--brand)]">
                <ShieldCheck size={11} />
                管理员
              </span>
            </div>
            <span className="text-[12px] text-[var(--mute)]">当前登录账号</span>
          </div>
        </div>
      </div>

      <div>
        <div className="ios-group-title">账号安全</div>
        <div className="ios-group">
          <button
            type="button"
            onClick={() => setEditingSelf(true)}
            className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left active:bg-[var(--ios-fill)]"
          >
            <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#e8f3ff] to-[#d7eaff] text-[var(--brand)] dark:from-[#1e2a3d] dark:to-[#182235]">
              <KeyRound size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] text-[var(--ink)]">修改用户名 / 密码</span>
              <span className="block text-[11px] text-[var(--mute)]">修改后需用新凭据重新登录</span>
            </span>
            <ChevronRight size={18} className="shrink-0 text-[var(--mute)]" />
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-1.5 pt-1">
          <span className="text-[13px] font-semibold tracking-[0.02em] text-[var(--text-secondary)]">
            账号管理
            <span className="ml-1.5 rounded-full bg-[var(--ios-fill)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--mute)]">
              {users.length}
            </span>
          </span>
          <button
            type="button"
            onClick={() => setEditor({ mode: 'create' })}
            className="flex items-center gap-1 rounded-full bg-[var(--brand)] px-3 py-1.5 text-[12px] font-medium text-white shadow-[0_4px_12px_-4px_rgba(0,122,255,0.5)] active:opacity-80"
          >
            <UserPlus size={14} />
            新增账号
          </button>
        </div>

        {loading && users.length === 0 ? (
          <div className="card py-8 text-center text-[13px] text-[var(--mute)]">加载中…</div>
        ) : users.length === 0 ? (
          <div className="card py-8 text-center text-[13px] text-[var(--mute)]">暂无账号数据</div>
        ) : (
          <div className="ios-group">
            {users.map((u, i) => {
              const isSelf = u.username === username
              return (
                <div
                  key={u.id}
                  className={cn(
                    'flex items-center gap-3 px-4 py-3.5',
                    i > 0 && 'shadow-[inset_0_0.5px_0_0_var(--hairline)]',
                  )}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#e8f3ff] to-[#d7eaff] text-[15px] font-semibold text-[var(--brand)] dark:from-[#1e2a3d] dark:to-[#182235]">
                    {(u.display_name || u.username || '?').slice(0, 1).toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditor({ mode: 'edit', user: u })}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-medium text-[var(--ink)]">
                        {u.display_name || u.username}
                      </span>
                      {isSelf ? (
                        <span className="shrink-0 rounded-full bg-[var(--brand)]/12 px-1.5 py-0.5 text-[10px] font-medium text-[var(--brand)]">
                          当前
                        </span>
                      ) : null}
                      {!u.is_active ? (
                        <span className="shrink-0 rounded-full bg-slate-500/15 px-1.5 py-0.5 text-[10px] text-slate-500">
                          已停用
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {u.roles.length > 0 ? (
                        u.roles.map((r) => (
                          <span
                            key={r}
                            className="rounded-full bg-[var(--ios-fill)] px-1.5 py-0.5 text-[10px] text-[var(--mute)]"
                          >
                            {roleLabel(r)}
                          </span>
                        ))
                      ) : (
                        <span className="text-[10px] text-[var(--mute)]">无角色</span>
                      )}
                      <span className="truncate text-[11px] text-[var(--mute)]">
                        @{u.username}
                        {u.last_login_at ? ` · ${formatTime(u.last_login_at)}` : ''}
                      </span>
                    </div>
                  </button>
                  <Toggle
                    checked={u.is_active}
                    label={`启用账号 ${u.username}`}
                    onChange={(v) => void toggleActive(u, v)}
                  />
                  <button
                    type="button"
                    aria-label="删除账号"
                    onClick={() => setRemoving(u)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-red-400 active:bg-red-500/10"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="ios-group">
        <button
          type="button"
          className="flex min-h-[52px] w-full items-center justify-center gap-1.5 px-4 text-[15px] font-medium text-[#ff3b30] active:bg-[var(--ios-fill)]"
          onClick={() =>
            void logout()
              .then(() => toast('已退出', 'success'))
              .catch((e) => toast((e as Error).message, 'error'))
          }
        >
          <LogOut size={17} />
          退出登录
        </button>
      </div>

      <AppCenterModal
        open={editingSelf}
        title="修改用户名 / 密码"
        onClose={() => {
          if (!selfBusy) setEditingSelf(false)
        }}
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              disabled={selfBusy}
              onClick={() => setEditingSelf(false)}
              className="h-11 flex-1 rounded-[10px] bg-[var(--ios-fill)] text-[16px] font-medium text-[var(--ink)] disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={selfBusy}
              onClick={() => void saveSelfCredentials()}
              className="h-11 flex-1 rounded-[10px] bg-[var(--brand)] text-[16px] font-semibold text-white disabled:opacity-50"
            >
              {selfBusy ? '保存中…' : '保存并重新登录'}
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="ios-group-title">修改用户名 / 密码</div>
          <div className="ios-group">
            <label className="flex min-h-[48px] items-center gap-3 px-4">
              <span className="w-[64px] shrink-0 text-[14px] text-[var(--mute)]">用户名</span>
              <input
                value={selfName}
                onChange={(e) => setSelfName(e.target.value)}
                placeholder="当前用户名"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="min-w-0 flex-1 !bg-transparent py-3 text-[16px] text-[var(--ink)] outline-none"
              />
            </label>
            <div className="ml-4 h-px bg-[var(--hairline)]" />
            <label className="flex min-h-[48px] items-center gap-3 px-4">
              <span className="w-[64px] shrink-0 text-[14px] text-[var(--mute)]">新密码</span>
              <input
                type="password"
                value={selfPass}
                onChange={(e) => setSelfPass(e.target.value)}
                placeholder="至少 6 位，含字母和数字"
                autoComplete="new-password"
                className="min-w-0 flex-1 !bg-transparent py-3 text-[16px] text-[var(--ink)] outline-none"
              />
            </label>
            <div className="ml-4 h-px bg-[var(--hairline)]" />
            <label className="flex min-h-[48px] items-center gap-3 px-4">
              <span className="w-[64px] shrink-0 text-[14px] text-[var(--mute)]">确认</span>
              <input
                type="password"
                value={selfPass2}
                onChange={(e) => setSelfPass2(e.target.value)}
                placeholder="再输一次新密码"
                autoComplete="new-password"
                className="min-w-0 flex-1 !bg-transparent py-3 text-[16px] text-[var(--ink)] outline-none"
              />
            </label>
          </div>
          <p className="px-1 text-[12px] text-[var(--mute)]">
            修改后旧登录会话全部失效，需用新凭据重新登录。
          </p>
        </div>
      </AppCenterModal>

      {editor ? (
        <UserEditor
          editor={editor}
          roles={roles}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null)
            void load()
          }}
        />
      ) : null}

      <AppCenterModal
        open={removing !== null}
        title="删除账号"
        onClose={() => {
          if (!busy) setRemoving(null)
        }}
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setRemoving(null)}
              className="h-11 flex-1 rounded-[10px] bg-[var(--ios-fill)] text-[16px] font-medium text-[var(--ink)] disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove()}
              className="h-11 flex-1 rounded-[10px] bg-red-500 text-[16px] font-semibold text-white disabled:opacity-50"
            >
              {busy ? '删除中…' : '确认删除'}
            </button>
          </div>
        }
      >
        <p className="text-[14px] leading-relaxed text-[var(--mute)]">
          将删除账号「{removing?.display_name || removing?.username}」，此操作不可恢复。
        </p>
      </AppCenterModal>
    </div>
  )
}

function UserEditor({
  editor,
  roles,
  onClose,
  onSaved,
}: {
  editor: EditorState
  roles: AuthRole[]
  onClose: () => void
  onSaved: () => void
}) {
  const { toast } = useOverlay()
  const isEdit = editor.mode === 'edit'
  const [username, setUsername] = useState(editor.user?.username ?? '')
  const [displayName, setDisplayName] = useState(editor.user?.display_name ?? '')
  const [password, setPassword] = useState('')
  const [selectedRoles, setSelectedRoles] = useState<Set<string>>(
    () => new Set(editor.user?.roles ?? []),
  )
  const [active, setActive] = useState(editor.user?.is_active ?? true)
  const [busy, setBusy] = useState(false)

  function toggleRole(name: string): void {
    setSelectedRoles((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  async function save(): Promise<void> {
    if (busy) return
    if (!isEdit && !username.trim()) {
      toast('请输入用户名', 'warn')
      return
    }
    if (!isEdit && password.length < 6) {
      toast('密码至少 6 位', 'warn')
      return
    }
    if (isEdit && password && password.length < 6) {
      toast('密码至少 6 位', 'warn')
      return
    }
    setBusy(true)
    try {
      if (isEdit && editor.user) {
        await updateUser(editor.user.id, {
          display_name: displayName.trim() || null,
          password: password || undefined,
          is_active: active,
          roles: [...selectedRoles],
        })
        toast('账号已更新', 'success')
      } else {
        await createUser({
          username: username.trim(),
          password,
          display_name: displayName.trim() || undefined,
          roles: [...selectedRoles],
        })
        toast('账号已创建', 'success')
      }
      onSaved()
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AppCenterModal
      open
      title={isEdit ? '编辑账号' : '新增账号'}
      onClose={() => {
        if (!busy) onClose()
      }}
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-11 flex-1 rounded-[10px] bg-[var(--ios-fill)] text-[16px] font-medium text-[var(--ink)] disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void save()}
            className="h-11 flex-1 rounded-[10px] bg-[var(--brand)] text-[16px] font-semibold text-white disabled:opacity-50"
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] text-[var(--mute)]">用户名</span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={isEdit}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="登录名"
            className="rounded-[10px] bg-[var(--ios-fill)] px-3 py-2.5 text-[14px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)] disabled:opacity-50"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] text-[var(--mute)]">显示名</span>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="可选，默认与用户名相同"
            className="rounded-[10px] bg-[var(--ios-fill)] px-3 py-2.5 text-[14px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] text-[var(--mute)]">{isEdit ? '新密码（留空不修改）' : '密码'}</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            placeholder={isEdit ? '留空则不修改' : '至少 6 位'}
            className="rounded-[10px] bg-[var(--ios-fill)] px-3 py-2.5 text-[14px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]"
          />
        </label>
        <div>
          <span className="text-[13px] text-[var(--mute)]">角色</span>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {roles.length === 0 ? (
              <span className="text-[12px] text-[var(--mute)]">暂无角色数据</span>
            ) : (
              roles.map((r) => {
                const on = selectedRoles.has(r.name)
                return (
                  <button
                    key={r.name}
                    type="button"
                    onClick={() => toggleRole(r.name)}
                    className={cn(
                      'rounded-full px-3 py-1.5 text-[12px] font-medium',
                      on ? 'bg-[var(--brand)] text-white' : 'bg-[var(--ios-fill)] text-[var(--ink)]',
                    )}
                  >
                    {r.label}
                  </button>
                )
              })
            )}
          </div>
        </div>
        {isEdit ? (
          <div className="flex items-center gap-3 px-1">
            <span className="flex-1 text-[14px] text-[var(--ink)]">启用账号</span>
            <Toggle checked={active} label="启用账号" onChange={setActive} />
          </div>
        ) : null}
      </div>
    </AppCenterModal>
  )
}
