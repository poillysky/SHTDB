'use client'

import { useState } from 'react'
import { ChevronRight, KeyRound, LogOut, ShieldCheck, Users } from 'lucide-react'
import { useOverlay } from '@/components/overlay/OverlayContext'
import { api } from '@/lib/api/client'
import { useAuth } from '@/providers/AuthProvider'

export type AccountSubPage = 'account-security' | 'accounts'

/** 账号主页：当前账号信息 + 进入账号安全 / 账号管理子页。 */
export function AccountSection({ onOpen }: { onOpen: (id: AccountSubPage) => void }) {
  const { username, logout } = useAuth()
  const { toast } = useOverlay()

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

      <div className="ios-group">
        <NavRow
          icon={<KeyRound size={18} />}
          title="修改用户名 / 密码"
          subtitle="修改后需用新凭据重新登录"
          onClick={() => onOpen('account-security')}
        />
        <NavRow
          icon={<Users size={18} />}
          title="账号管理"
          subtitle="用户列表、角色与启用状态"
          onClick={() => onOpen('accounts')}
          divider
        />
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
    </div>
  )
}

function NavRow({
  icon,
  title,
  subtitle,
  onClick,
  divider,
}: {
  icon: React.ReactNode
  title: string
  subtitle: string
  onClick: () => void
  divider?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        divider
          ? 'flex min-h-[60px] w-full items-center gap-3 px-4 text-left shadow-[inset_0_0.5px_0_0_var(--hairline)] active:bg-[var(--ios-fill)]'
          : 'flex min-h-[60px] w-full items-center gap-3 px-4 text-left active:bg-[var(--ios-fill)]'
      }
    >
      <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#e8f3ff] to-[#d7eaff] text-[var(--brand)] dark:from-[#1e2a3d] dark:to-[#182235]">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] text-[var(--ink)]">{title}</span>
        <span className="block text-[11px] text-[var(--mute)]">{subtitle}</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-[var(--mute)]" />
    </button>
  )
}

/** 账号安全子页：修改当前账号用户名 / 密码。 */
export function AccountSecuritySection() {
  const { username, logout } = useAuth()
  const { toast } = useOverlay()
  const [name, setName] = useState(username)
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(): Promise<void> {
    if (busy) return
    if (!name.trim()) {
      toast('请输入用户名', 'warn')
      return
    }
    if (pass.length < 6 || !/[A-Za-z]/.test(pass) || !/\d/.test(pass)) {
      toast('密码至少 6 位，且同时含字母和数字', 'warn')
      return
    }
    if (pass !== pass2) {
      toast('两次输入的密码不一致', 'warn')
      return
    }
    setBusy(true)
    try {
      await api.authUpdateCredentials(name.trim(), pass)
      toast('凭据已更新，请重新登录', 'success')
      await logout()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5 pb-8 pt-2">
      <div className="card flex items-center gap-3 p-4">
        <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-gradient-to-br from-[#e8f3ff] to-[#d7eaff] text-[var(--brand)] dark:from-[#1e2a3d] dark:to-[#182235]">
          <KeyRound size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium text-[var(--ink)]">当前账号：{username}</p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--mute)]">
            修改后所有旧登录会话失效，需要用新凭据重新登录。
          </p>
        </div>
      </div>

      <div>
        <div className="ios-group-title">账号凭据</div>
        <div className="ios-group">
          <label className="flex min-h-[52px] items-center gap-3 px-4">
            <span className="w-[64px] shrink-0 text-[14px] text-[var(--mute)]">用户名</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="当前用户名"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="min-w-0 flex-1 !bg-transparent py-3 text-[16px] text-[var(--ink)] outline-none"
            />
          </label>
          <div className="ml-4 h-px bg-[var(--hairline)]" />
          <label className="flex min-h-[52px] items-center gap-3 px-4">
            <span className="w-[64px] shrink-0 text-[14px] text-[var(--mute)]">新密码</span>
            <input
              type="password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              placeholder="至少 6 位，含字母和数字"
              autoComplete="new-password"
              className="min-w-0 flex-1 !bg-transparent py-3 text-[16px] text-[var(--ink)] outline-none"
            />
          </label>
          <div className="ml-4 h-px bg-[var(--hairline)]" />
          <label className="flex min-h-[52px] items-center gap-3 px-4">
            <span className="w-[64px] shrink-0 text-[14px] text-[var(--mute)]">确认</span>
            <input
              type="password"
              value={pass2}
              onChange={(e) => setPass2(e.target.value)}
              placeholder="再输一次新密码"
              autoComplete="new-password"
              className="min-w-0 flex-1 !bg-transparent py-3 text-[16px] text-[var(--ink)] outline-none"
            />
          </label>
        </div>
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => void save()}
        className="h-12 rounded-[12px] bg-[var(--brand)] text-[16px] font-semibold text-white disabled:opacity-50"
      >
        {busy ? '保存中…' : '保存并重新登录'}
      </button>
    </div>
  )
}
