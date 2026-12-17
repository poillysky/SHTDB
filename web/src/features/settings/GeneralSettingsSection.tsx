'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useOverlay } from '@/components/overlay/OverlayContext'
import { cn } from '@/lib/utils'
import { fetchSiteSettings, saveSiteSettings } from '@/lib/api/system'

const RESOURCE_FORMAT = [
  { no: 1, name: '标题', note: '' },
  { no: 2, name: '文件大小', note: '帖子内容 → 标题 → 资源链接，命中即停' },
  { no: 3, name: '预览图', note: '最多 6 张' },
  { no: 4, name: '来源论坛名', note: '' },
  { no: 5, name: '来源板块名', note: '含子分类，如：国产原创 · 国产无码' },
  { no: 6, name: 'magnet 或 ED2K 链接', note: '' },
  { no: 7, name: '帖子原链接', note: '' },
  { no: 8, name: '资源解压密码', note: '如有则解析入库，无则留空' },
] as const

function Field({
  label,
  value,
  onChange,
  placeholder,
  disabled,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  disabled?: boolean
}) {
  return (
    <label className="flex flex-col gap-1.5 px-4 py-3">
      <span className="text-[13px] text-[var(--mute)]">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        className="w-full rounded-[8px] bg-[var(--ios-fill)] px-2.5 py-2 text-[14px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)] disabled:opacity-50"
      />
    </label>
  )
}

export function NetworkSettingsSection() {
  const { toast } = useOverlay()
  const [proxy, setProxy] = useState('')
  const [searchFront, setSearchFront] = useState('http://localhost:3010')
  const [flareUrl, setFlareUrl] = useState('')
  const [intervalLabel, setIntervalLabel] = useState('连续无间隔')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const s = await fetchSiteSettings()
      setProxy(s.web_crawler_proxy || '')
      setSearchFront(s.search_frontend_url || 'http://localhost:3010')
      setFlareUrl(s.flaresolverr_url || '')
      setIntervalLabel(s.crawl_interval_label || '连续无间隔')
    } catch (e) {
      toast(e instanceof Error ? e.message : '读取配置失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    // 读取站点配置属于 effect 的正当用途
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  async function save(e: FormEvent): Promise<void> {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      const saved = await saveSiteSettings({
        web_crawler_proxy: proxy.trim(),
        search_frontend_url: searchFront.trim() || 'http://localhost:3010',
        flaresolverr_url: flareUrl.trim(),
      })
      setProxy(saved.web_crawler_proxy || '')
      setSearchFront(saved.search_frontend_url || 'http://localhost:3010')
      setFlareUrl(saved.flaresolverr_url || '')
      toast('通用配置已保存', 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4 pb-8 pt-2">
      <div>
        <div className="ios-group-title">运行参数</div>
        <div className="ios-group">
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="min-w-0 flex-1 text-[14px] text-[var(--ink)]">爬取间隔</span>
            <span className="text-[13px] text-[var(--mute)]">{intervalLabel}</span>
          </div>
          <div className="shadow-[inset_0_0.5px_0_0_var(--hairline)]">
            <Field
              label="搜索前端地址"
              value={searchFront}
              onChange={setSearchFront}
              disabled={loading}
            />
          </div>
          <div className="shadow-[inset_0_0.5px_0_0_var(--hairline)]">
            <Field
              label="HTTP 代理"
              value={proxy}
              onChange={setProxy}
              placeholder="http://127.0.0.1:7890"
              disabled={loading}
            />
          </div>
          <div className="shadow-[inset_0_0.5px_0_0_var(--hairline)]">
            <Field
              label="FlareSolverr（可选）"
              value={flareUrl}
              onChange={setFlareUrl}
              placeholder="例 http://127.0.0.1:8191/v1"
              disabled={loading}
            />
          </div>
        </div>
      </div>

      <p className="px-1 text-[12px] leading-relaxed text-[var(--mute)]">
        代理用于联通探测与 HTTP 读帖。FlareSolverr 可空：未填时遇到 Cloudflare 走浏览器等待；填写后优先用它过验证并写入
        Cookie。请求延迟与冷却在论坛配置中调整。
      </p>

      <button
        type="submit"
        disabled={loading || saving}
        className="h-12 rounded-[12px] bg-[var(--brand)] text-[16px] font-semibold text-white disabled:opacity-50"
      >
        {saving ? '保存中…' : '保存通用配置'}
      </button>
    </form>
  )
}

export function ResourceFormatSection() {
  return (
    <div className="flex flex-col gap-4 pb-8 pt-2">
      <div>
        <div className="ios-group-title">统一入库资源格式</div>
        <div className="ios-group">
          {RESOURCE_FORMAT.map((item, i) => (
            <div
              key={item.no}
              className={cn(
                'flex items-center gap-3 px-4 py-2.5',
                i > 0 && 'shadow-[inset_0_0.5px_0_0_var(--hairline)]',
              )}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[rgba(0,122,255,0.1)] text-[10px] font-semibold tabular-nums text-[var(--brand)]">
                {item.no}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] text-[var(--ink)]">{item.name}</span>
                {item.note ? (
                  <span className="block text-[11px] leading-relaxed text-[var(--mute)]">
                    {item.note}
                  </span>
                ) : null}
              </span>
            </div>
          ))}
        </div>
        <p className="px-1 pt-2 text-[11px] leading-relaxed text-[var(--mute)]">
          站点级统一格式，不按论坛单独配置。
        </p>
      </div>
    </div>
  )
}
