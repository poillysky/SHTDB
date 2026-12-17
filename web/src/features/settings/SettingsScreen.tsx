'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  Archive,
  BarChart3,
  Check,
  ChevronRight,
  FileText,
  Globe,
  Info,
  Moon,
  Package,
  Palette,
  RotateCcw,
  Sun,
  Users,
} from 'lucide-react'
import { useAppStore } from '@/lib/stores/app'
import { AppPush } from '@/components/ui/AppPush'
import { getThemeMode, setThemeMode, subscribeTheme, type ThemeMode } from '@/lib/theme'
import type { TabRoute } from '@/shell'
import { makeHref } from '@/shell/nav/urlNav'
import { usePageHistory, useTabLocation, useTabUrlSync } from '@/shell/nav/useTabHistory'
import { cn } from '@/lib/utils'
import { AccountSection, AccountSecuritySection } from './AccountSection'
import { AccountsManagementSection } from './AccountsSection'
import {
  BackupSection,
  DataOverviewSection,
  DataResetSection,
  ExportSection,
} from './DataSection'
import { NetworkSettingsSection, ResourceFormatSection } from './GeneralSettingsSection'

const SETTINGS_TAB: TabRoute = '/settings'
const SETTINGS_ROOT_HREF = makeHref(SETTINGS_TAB)

type SectionId =
  | 'account'
  | 'account-security'
  | 'accounts'
  | 'appearance'
  | 'network'
  | 'resource-format'
  | 'data-overview'
  | 'export'
  | 'backup'
  | 'data-reset'
  | 'about'

type Stack = { kind: 'hub' } | { kind: 'section'; id: SectionId }

const SECTIONS: Array<{ id: SectionId; label: string; icon: typeof Info }> = [
  { id: 'account', label: '账号', icon: Users },
  { id: 'appearance', label: '外观', icon: Palette },
  { id: 'resource-format', label: '资源格式', icon: FileText },
  { id: 'data-overview', label: '数据概览', icon: BarChart3 },
  { id: 'export', label: '资源包导出', icon: Package },
  { id: 'backup', label: '资源库备份', icon: Archive },
  { id: 'data-reset', label: '导入与清空', icon: RotateCcw },
  { id: 'network', label: '网络与代理', icon: Globe },
  { id: 'about', label: '关于', icon: Info },
]

const SECTION_LABELS: Record<SectionId, string> = {
  account: '账号',
  'account-security': '修改用户名 / 密码',
  accounts: '账号管理',
  appearance: '外观',
  network: '网络与代理',
  'resource-format': '资源格式',
  'data-overview': '数据概览',
  export: '资源包导出',
  backup: '资源库备份',
  'data-reset': '导入与清空',
  about: '关于',
}

export function SettingsScreen() {
  const [stack, setStack] = useState<Stack>({ kind: 'hub' })
  const href = stack.kind === 'hub' ? SETTINGS_ROOT_HREF : makeHref(SETTINGS_TAB, [stack.id])

  useTabUrlSync(SETTINGS_TAB, href)
  useTabLocation(SETTINGS_TAB, (route) => {
    const [head] = route.segments
    if (head && head in SECTION_LABELS) {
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
    return (
      <AppPush
        title={SECTION_LABELS[stack.id]}
        onBack={() => history.back()}
        scrollMode="top"
      >
        {stack.id === 'account' && <AccountSection onOpen={open} />}
        {stack.id === 'account-security' && <AccountSecuritySection />}
        {stack.id === 'accounts' && <AccountsManagementSection />}
        {stack.id === 'appearance' && <AppearanceSection />}
        {stack.id === 'network' && <NetworkSettingsSection />}
        {stack.id === 'resource-format' && <ResourceFormatSection />}
        {stack.id === 'data-overview' && <DataOverviewSection />}
        {stack.id === 'export' && <ExportSection />}
        {stack.id === 'backup' && <BackupSection />}
        {stack.id === 'data-reset' && <DataResetSection />}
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

      <Group title="资源包">
        <Row label="数据库" value={info?.database ?? 'PostgreSQL / shtdb'} />
        <Divider />
        <Row label="导出格式" value={info?.export_format ?? 'avdb-compatible + shtdb-extras'} />
        <Divider />
        <Row label="发布目标" value={info?.github_repo ?? 'poillysky/SHTDB'} />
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
