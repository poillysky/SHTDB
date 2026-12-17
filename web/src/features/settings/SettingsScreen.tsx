'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  Check,
  ChevronRight,
  Database,
  Info,
  KeyRound,
  LogOut,
  Moon,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Users,
} from 'lucide-react'
import { api } from '@/lib/api/client'
import { useAppStore } from '@/lib/stores/app'
import { useAuth } from '@/providers/AuthProvider'
import { AppCenterModal } from '@/components/ui/AppCenterModal'
import { AppPush } from '@/components/ui/AppPush'
import { useOverlay } from '@/components/overlay/OverlayContext'
import { getThemeMode, setThemeMode, subscribeTheme, type ThemeMode } from '@/lib/theme'
import type { TabRoute } from '@/shell'
import { makeHref } from '@/shell/nav/urlNav'
import { usePageHistory, useTabLocation, useTabUrlSync } from '@/shell/nav/useTabHistory'
import { cn } from '@/lib/utils'
import { AccountsSection } from './AccountsSection'
import { DataSection } from './DataSection'
import { GeneralSettingsSection } from './GeneralSettingsSection'

const SETTINGS_TAB: TabRoute = '/settings'
const SETTINGS_ROOT_HREF = makeHref(SETTINGS_TAB)

type SectionId = 'general' | 'data' | 'accounts' | 'account' | 'appearance' | 'about'

type Stack = { kind: 'hub' } | { kind: 'section'; id: SectionId }

const SECTIONS: Array<{ id: SectionId; label: string; icon: typeof Info }> = [
  { id: 'general', label: '通用配置', icon: SlidersHorizontal },
  { id: 'data', label: '数据与备份', icon: Database },
  { id: 'accounts', label: '账号管理', icon: Users },
  { id: 'account', label: '当前账号', icon: LogOut },
  { id: 'appearance', label: '外观', icon: Palette },
  { id: 'about', label: '关于', icon: Info },
]

export function SettingsScreen() {
  const [stack, setStack] = useState<Stack>({ kind: 'hub' })
  const href = stack.kind === 'hub' ? SETTINGS_ROOT_HREF : makeHref(SETTINGS_TAB, [stack.id])

  useTabUrlSync(SETTINGS_TAB, href)
  useTabLocation(SETTINGS_TAB, (route) => {
    const [head] = route.segments
    if (head && SECTIONS.some((s) => s.id === head)) {
      setStack({ kind: 'section', id: head as SectionId })
      return
    }
    setStack({ kind: 'hub' })
  })
  const history = usePageHistory(SETTINGS_TAB, SETTINGS_ROOT_HREF, () => setStack({ kind: 'hub' }))

  function open(id: SectionId): void {
    setStack({ kind: 'section', id })
    history.push(makeHref(SETTINGS_TAB, [id]))
  }

  if (stack.kind === 'section') {
    const meta = SECTIONS.find((s) => s.id === stack.id)
    return (
      <AppPush
        title={meta?.label ?? '设置'}
        onBack={() => history.back()}
        scrollMode="top"
      >
        {stack.id === 'general' && <GeneralSettingsSection />}
        {stack.id === 'data' && <DataSection />}
        {stack.id === 'accounts' && <AccountsSection />}
        {stack.id === 'account' && <AccountSection />}
        {stack.id === 'appearance' && <AppearanceSection />}
        {stack.id === 'about' && <AboutSection />}
      </AppPush>
    )
  }

  return (
    <div className="app-hub">
      <header className="app-page-head">
        <div className="app-page-head__side" />
        <h1 className="app-page-title">系统设置</h1>
        <div className="app-page-head__side app-page-head__side--right" />
      </header>

      <div className="app-hub__scroll">
        <div className="ios-group">
          {SECTIONS.map((s, i) => {
            const Icon = s.icon
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => open(s.id)}
                className={cn(
                  'flex min-h-[56px] w-full items-center gap-3 px-4 text-left active:bg-[var(--ios-fill)]',
                  i > 0 && 'shadow-[inset_0_0.5px_0_0_var(--hairline)]',
                )}
              >
                <span className="flex h-[24px] w-[24px] shrink-0 items-center justify-center text-[var(--ink)]">
                  <Icon size={21} strokeWidth={1.8} />
                </span>
                <span className="min-w-0 flex-1 truncate text-[16px] text-[var(--ink)]">
                  {s.label}
                </span>
                <ChevronRight size={16} className="shrink-0 text-[var(--mute)]" />
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* ───────────────────────────────────────────────────────────── 关于 ── */

function AboutSection() {
  const info = useAppStore((s) => s.info)
  const sys = useAppStore((s) => s.sys)
  const sseState = useAppStore((s) => s.sseState)
  const refreshInfo = useAppStore((s) => s.refreshInfo)

  useEffect(() => {
    void refreshInfo().catch(() => undefined)
  }, [refreshInfo])

  const sseLabel =
    sseState === 'open'
      ? '正常'
      : sseState === 'retrying'
        ? '重连中'
        : sseState === 'closed'
          ? '已断开'
          : '连接中'

  return (
    <div className="flex flex-col gap-5 pb-8 pt-2">
      <Group title="服务">
        <Row label="名称" value={info?.name ?? 'SHTDB'} />
        <Divider />
        <Row label="版本" value={info ? `${info.version}${info.build ? ` (${info.build})` : ''}` : '—'} />
        <Divider />
        <Row label="运行平台" value={info ? `${info.os}/${info.arch}` : '—'} />
        <Divider />
        <Row label="实时连接" value={sseLabel} tone={sseState === 'open' ? 'ok' : 'warn'} />
      </Group>

      <Group title="资源库">
        <Row label="资源总数" value={sys ? `${sys.resources_total}` : '—'} />
        <Divider />
        <Row label="来源总数" value={sys ? `${sys.sources_total}` : '—'} />
        <Divider />
        <Row label="运行中任务" value={sys ? `${sys.tasks_running}` : '—'} />
      </Group>
    </div>
  )
}

/* ───────────────────────────────────────────────────────────── 外观 ── */

function AppearanceSection() {
  const mode = useSyncExternalStore(subscribeTheme, getThemeMode, () => 'light' as ThemeMode)
  const options: Array<{ value: ThemeMode; label: string; icon: typeof Sun }> = [
    { value: 'light', label: '浅色', icon: Sun },
    { value: 'dark', label: '深色', icon: Moon },
    { value: 'system', label: '跟随系统', icon: Palette },
  ]

  return (
    <div className="flex flex-col gap-5 pb-8 pt-2">
      <div>
        <div className="ios-group-title">主题</div>
        <div className="flex flex-col gap-2.5">
          {options.map((o) => {
            const Icon = o.icon
            const active = mode === o.value
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={active}
                onClick={() => setThemeMode(o.value)}
                className={cn(
                  'flex w-full flex-col items-center gap-2 rounded-[16px] border-2 bg-[var(--ios-cell)] p-2.5 transition-colors active:opacity-70',
                  active ? 'border-[var(--brand)]' : 'border-transparent shadow-[var(--shadow-card)]',
                )}
              >
                <ThemePreview mode={o.value} active={active} />
                <span
                  className={cn(
                    'flex flex-col items-center gap-1 text-[14px] font-medium',
                    active ? 'text-[var(--brand)]' : 'text-[var(--ink)]',
                  )}
                >
                  <Icon size={16} />
                  {o.label}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function ThemePreview({ mode, active }: { mode: ThemeMode; active: boolean }) {
  const dark = mode === 'dark'
  return (
    <span
      className="relative block h-[72px] w-full overflow-hidden rounded-[10px]"
      style={{
        background:
          mode === 'system'
            ? 'linear-gradient(90deg,#f2f2f7 50%,#1c1c1e 50%)'
            : dark
              ? '#1c1c1e'
              : '#f2f2f7',
      }}
    >
      <span
        className="absolute left-2 right-2 top-2 h-4 rounded-[4px]"
        style={{ background: dark ? '#2c2c2e' : '#ffffff' }}
      />
      <span
        className="absolute bottom-2 left-2 right-2 h-[20px] rounded-[4px]"
        style={{ background: dark ? '#2c2c2e' : '#ffffff' }}
      />
      {active && (
        <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--brand)] text-white">
          <Check size={10} strokeWidth={3} />
        </span>
      )}
    </span>
  )
}

/* ───────────────────────────────────────────────────────────── 账号 ── */

function AccountSection() {
  const { username, logout } = useAuth()
  const { toast } = useOverlay()
  const [u, setU] = useState(username)
  const [p, setP] = useState('')
  const [p2, setP2] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)

  async function saveCreds(): Promise<void> {
    if (busy) return
    if (!u.trim()) {
      toast('请输入用户名', 'warn')
      return
    }
    if (p.length < 6 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) {
      toast('密码至少 6 位，且同时含字母和数字', 'warn')
      return
    }
    if (p !== p2) {
      toast('两次输入的密码不一致', 'warn')
      return
    }
    setBusy(true)
    try {
      await api.authUpdateCredentials(u.trim(), p)
      // 后端会让旧会话全部失效，必须重新登录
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
      <div className="card flex items-center gap-4 p-4">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5ac8fa] to-[var(--brand)] text-[24px] font-semibold text-white shadow-[0_8px_20px_rgba(0,122,255,0.3)]">
          {(username || 'S').slice(0, 1).toUpperCase()}
        </span>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <span className="max-w-full truncate text-[20px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
            {username || '未设置用户名'}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-[rgba(0,122,255,0.1)] px-2 py-0.5 text-[11px] font-medium text-[var(--brand)]">
            <ShieldCheck size={11} />
            管理员
          </span>
        </div>
      </div>

      <div>
        <div className="ios-group-title">账号安全</div>
        <div className="ios-group">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left active:bg-[var(--ios-fill)]"
          >
            <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-[rgba(0,122,255,0.1)] text-[var(--brand)]">
              <KeyRound size={17} />
            </span>
            <span className="min-w-0 flex-1 text-[16px] text-[var(--ink)]">修改密码</span>
            <ChevronRight size={18} className="shrink-0 text-[var(--mute)]" />
          </button>
        </div>
      </div>

      <div className="ios-group">
        <button
          type="button"
          className="flex min-h-[52px] w-full items-center justify-center gap-1.5 px-4 text-[16px] font-medium text-[#ff3b30] active:bg-[var(--ios-fill)]"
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
        open={editing}
        title="修改用户名 / 密码"
        onClose={() => {
          if (!busy) setEditing(false)
        }}
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing(false)}
              className="h-11 flex-1 rounded-[10px] bg-[var(--ios-fill)] text-[16px] font-medium text-[var(--ink)] disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveCreds()}
              className="h-11 flex-1 rounded-[10px] bg-[var(--brand)] text-[16px] font-semibold text-white disabled:opacity-50"
            >
              {busy ? '保存中…' : '保存并重新登录'}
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
                value={u}
                onChange={(e) => setU(e.target.value)}
                placeholder="当前用户名"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="min-w-0 flex-1 !bg-transparent py-3 text-[16px] text-[var(--ink)] outline-none"
              />
            </label>
            <Divider />
            <label className="flex min-h-[48px] items-center gap-3 px-4">
              <span className="w-[64px] shrink-0 text-[14px] text-[var(--mute)]">新密码</span>
              <input
                type="password"
                value={p}
                onChange={(e) => setP(e.target.value)}
                placeholder="至少 6 位，含字母和数字"
                autoComplete="new-password"
                className="min-w-0 flex-1 !bg-transparent py-3 text-[16px] text-[var(--ink)] outline-none"
              />
            </label>
            <Divider />
            <label className="flex min-h-[48px] items-center gap-3 px-4">
              <span className="w-[64px] shrink-0 text-[14px] text-[var(--mute)]">确认</span>
              <input
                type="password"
                value={p2}
                onChange={(e) => setP2(e.target.value)}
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
    </div>
  )
}

/* ─────────────────────────────────────────────────────────── 小部件 ── */

function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div>
      {title ? <div className="ios-group-title">{title}</div> : null}
      <div className="ios-group">{children}</div>
    </div>
  )
}

function Divider() {
  return <div className="ml-4 h-px bg-[var(--hairline)]" />
}

function Row({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone?: 'ok' | 'warn' | 'bad'
}) {
  const color =
    tone === 'ok'
      ? 'bg-emerald-500/15 text-emerald-600'
      : tone === 'warn'
        ? 'bg-amber-500/15 text-amber-600'
        : tone === 'bad'
          ? 'bg-red-500/15 text-red-500'
          : 'text-[var(--ink)]'
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="min-w-0 flex-1 truncate text-[15px] text-[var(--ink)]">{label}</span>
      <span
        className={cn(
          'shrink-0 font-medium',
          tone ? 'rounded-full px-2 py-0.5 text-[13px]' : 'text-[15px]',
          color,
        )}
      >
        {value}
      </span>
    </div>
  )
}
