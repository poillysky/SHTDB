'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, Star } from 'lucide-react'
import { useOverlay } from '@/components/overlay/OverlayContext'
import { Toggle } from '@/components/ui/Toggle'
import {
  clearBoardCursor,
  fetchForumRules,
  saveForumConfig,
  setActiveBoard,
  setActiveForum,
  setEnabledBoards,
  testForumLink,
} from '@/lib/api/forums'
import type { ForumBoard, ForumCrawlerConfig, ForumItem } from '@/lib/api/types'
import { cn } from '@/lib/utils'

function NumberField({
  label,
  value,
  onChange,
  min,
  hint,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  min?: number
  hint?: string
}) {
  return (
    <label className="flex items-center gap-3 px-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] text-[var(--ink)]">{label}</span>
        {hint ? <span className="block text-[11px] text-[var(--mute)]">{hint}</span> : null}
      </span>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="w-[84px] shrink-0 rounded-[8px] bg-[var(--ios-fill)] px-2 py-1.5 text-right text-[14px] tabular-nums text-[var(--ink)] outline-none"
      />
    </label>
  )
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
  multiline,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  multiline?: boolean
}) {
  return (
    <label className="flex flex-col gap-1.5 px-4 py-3">
      <span className="text-[13px] text-[var(--mute)]">{label}</span>
      {multiline ? (
        <textarea
          rows={2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="w-full resize-none rounded-[8px] bg-[var(--ios-fill)] px-2.5 py-2 text-[13px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]"
        />
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="w-full rounded-[8px] bg-[var(--ios-fill)] px-2.5 py-2 text-[13px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]"
        />
      )}
    </label>
  )
}

function boardKey(b: ForumBoard): string {
  return b.key || b.fid
}

function boardLabel(b: ForumBoard): string {
  return b.type_name || b.name || b.board_name || b.fid
}

export function ForumDetail({
  forumId,
  onChanged,
}: {
  forumId: string
  onChanged: () => void
}) {
  const { toast } = useOverlay()
  const [forum, setForum] = useState<ForumItem | null>(null)
  const [activeForumId, setActiveForumId] = useState('')
  const [config, setConfig] = useState<ForumCrawlerConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const out = await fetchForumRules()
      const target = out.forums.find((f) => f.id === forumId) ?? null
      setForum(target)
      setActiveForumId(out.active_forum_id || out.focus_forum_id || '')
      const cfg = out.forum_configs?.[forumId] ?? target?.crawler_config ?? null
      setConfig(cfg ? { ...cfg } : null)
    } catch (e) {
      toast(e instanceof Error ? e.message : '加载论坛配置失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [forumId, toast])

  useEffect(() => {
    // 读取论坛配置属于 effect 的正当用途
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const boards = useMemo(() => forum?.boards ?? [], [forum])
  const enabledFids = useMemo(() => {
    const list = config?.enabled_board_fids?.length
      ? config.enabled_board_fids
      : boards.filter((b) => b.enabled).map(boardKey)
    return new Set(list)
  }, [boards, config])

  function patch(p: Partial<ForumCrawlerConfig>): void {
    setConfig((prev) => (prev ? { ...prev, ...p } : prev))
  }

  async function save(): Promise<void> {
    if (!config || saving) return
    setSaving(true)
    try {
      const out = await saveForumConfig(forumId, config)
      setConfig({ ...out.config })
      toast('论坛配置已保存', 'success')
      onChanged()
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function act(key: string, fn: () => Promise<string>): Promise<void> {
    if (busy) return
    setBusy(key)
    try {
      const msg = await fn()
      toast(msg, 'success')
      await load()
      onChanged()
    } catch (e) {
      toast(e instanceof Error ? e.message : '操作失败', 'error')
    } finally {
      setBusy(null)
    }
  }

  function toggleBoard(b: ForumBoard, next: boolean): void {
    const key = boardKey(b)
    const set = new Set(enabledFids)
    if (next) set.add(key)
    else set.delete(key)
    void act(`board-${key}`, async () => {
      const out = await setEnabledBoards(forumId, [...set])
      return out.message || (next ? '已启用板块' : '已停用板块')
    })
  }

  if (loading && !forum) {
    return <div className="py-10 text-center text-[13px] text-[var(--mute)]">加载中…</div>
  }
  if (!forum) {
    return <div className="py-10 text-center text-[13px] text-[var(--mute)]">未找到该论坛</div>
  }

  return (
    <div className="flex flex-col gap-4 pb-8 pt-2">
      <div className="card flex items-center gap-3 p-4">
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-semibold text-[var(--ink)]">{forum.name}</p>
          <p className="mt-0.5 truncate text-[12px] text-[var(--mute)]">{forum.base_url}</p>
        </div>
        {activeForumId !== forumId ? (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void act('focus', async () => {
              const out = await setActiveForum(forumId)
              return out.message || '已设为调度焦点'
            })}
            className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--ios-fill)] px-3 py-1.5 text-[12px] text-[var(--ink)] disabled:opacity-40"
          >
            <Star size={13} />
            设为焦点
          </button>
        ) : (
          <span className="shrink-0 rounded-full bg-[rgba(0,122,255,0.1)] px-2.5 py-1 text-[11px] font-medium text-[var(--brand)]">
            调度焦点
          </span>
        )}
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void act('link', async () => {
            const out = await testForumLink(forumId)
            return out.ok
              ? `连通正常${out.elapsed_ms != null ? ` · ${out.elapsed_ms}ms` : ''}`
              : `连通失败：${out.message}`
          })}
          className="flex-1 rounded-[10px] bg-[var(--ios-fill)] py-2.5 text-[13px] text-[var(--ink)] disabled:opacity-40"
        >
          {busy === 'link' ? '测试中…' : '测试连通性'}
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void act('reload', async () => {
            await load()
            return '已刷新'
          })}
          className="flex items-center justify-center gap-1 rounded-[10px] bg-[var(--ios-fill)] px-4 py-2.5 text-[13px] text-[var(--ink)] disabled:opacity-40"
        >
          <RefreshCw size={14} />
          刷新
        </button>
      </div>

      {config ? (
        <>
          <div>
            <div className="ios-group-title">爬虫开关</div>
            <div className="ios-group">
              <div className="flex min-h-[52px] items-center gap-3 px-4">
                <span className="min-w-0 flex-1 text-[15px] text-[var(--ink)]">启用该论坛爬虫</span>
                <Toggle
                  checked={config.web_crawler_enabled}
                  label="启用论坛爬虫"
                  onChange={(v) => patch({ web_crawler_enabled: v })}
                />
              </div>
              <div className="flex min-h-[52px] items-center gap-3 px-4 shadow-[inset_0_0.5px_0_0_var(--hairline)]">
                <span className="min-w-0 flex-1 text-[15px] text-[var(--ink)]">自动发现板块</span>
                <Toggle
                  checked={config.web_crawler_auto_discover}
                  label="自动发现板块"
                  onChange={(v) => patch({ web_crawler_auto_discover: v })}
                />
              </div>
              <div className="flex min-h-[52px] items-center gap-3 px-4 shadow-[inset_0_0.5px_0_0_var(--hairline)]">
                <span className="min-w-0 flex-1 text-[15px] text-[var(--ink)]">要求结构化描述</span>
                <Toggle
                  checked={config.web_crawler_require_structured_desc}
                  label="要求结构化描述"
                  onChange={(v) => patch({ web_crawler_require_structured_desc: v })}
                />
              </div>
              <div className="flex min-h-[52px] items-center gap-3 px-4 shadow-[inset_0_0.5px_0_0_var(--hairline)]">
                <span className="min-w-0 flex-1 text-[15px] text-[var(--ink)]">每帖仅取一条主链</span>
                <Toggle
                  checked={config.web_crawler_one_link_per_thread}
                  label="每帖仅取一条主链"
                  onChange={(v) => patch({ web_crawler_one_link_per_thread: v })}
                />
              </div>
            </div>
          </div>

          <div>
            <div className="ios-group-title">基础参数</div>
            <div className="ios-group">
              <TextField
                label="入口 URL（逗号分隔）"
                value={config.web_crawl_urls}
                onChange={(v) => patch({ web_crawl_urls: v })}
                multiline
              />
              {forumId === '2048' ? (
                <TextField
                  label="上次成功入口"
                  value={config.preferred_entry_url || ''}
                  onChange={(v) => patch({ preferred_entry_url: v })}
                  placeholder="可选，优先尝试该入口"
                />
              ) : null}
              <div className="flex min-h-[52px] items-center gap-3 px-4">
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] text-[var(--ink)]">轮间间隔</span>
                  <span className="block text-[11px] text-[var(--mute)]">
                    一轮结束立即下一轮
                  </span>
                </span>
                <span className="shrink-0 text-[13px] text-[var(--mute)]">连续无间隔</span>
              </div>
              <NumberField
                label="请求延迟（秒）"
                hint="每帖间隔，默认 1 秒"
                value={config.web_crawler_request_delay}
                onChange={(v) => patch({ web_crawler_request_delay: v })}
                min={0}
              />
              <NumberField
                label="单轮目标入库数"
                hint="0 表示不限制"
                value={config.web_crawler_target_imports}
                onChange={(v) => patch({ web_crawler_target_imports: v })}
                min={0}
              />
            </div>
          </div>

          <div>
            <div className="ios-group-title">请求与限速</div>
            <div className="ios-group">
              <NumberField
                label="请求超时（秒）"
                hint="单次打开网页最多等多久"
                value={config.web_crawler_timeout}
                onChange={(v) => patch({ web_crawler_timeout: v })}
                min={1}
              />
              <NumberField
                label="取页重试次数"
                hint="打开失败时再试几次"
                value={config.web_crawler_fetch_retries}
                onChange={(v) => patch({ web_crawler_fetch_retries: v })}
                min={0}
              />
              <NumberField
                label="连续失败阈值"
                hint="连续失败这么多次就暂停"
                value={config.web_crawler_fetch_failure_threshold}
                onChange={(v) => patch({ web_crawler_fetch_failure_threshold: v })}
                min={1}
              />
              <NumberField
                label="失败冷却（秒）"
                hint="暂停时歇多久"
                value={config.web_crawler_fetch_cooldown_seconds}
                onChange={(v) => patch({ web_crawler_fetch_cooldown_seconds: v })}
                min={0}
              />
              <NumberField
                label="每轮最大冷却"
                hint="本轮暂停超过此次数就结束本轮"
                value={config.web_crawler_fetch_max_cooldowns}
                onChange={(v) => patch({ web_crawler_fetch_max_cooldowns: v })}
                min={1}
              />
              <NumberField
                label="自动节流上限（秒）"
                hint="失败变多时自动多等，最多等到该秒数"
                value={config.web_crawler_autothrottle_max_delay}
                onChange={(v) => patch({ web_crawler_autothrottle_max_delay: v })}
                min={0}
              />
              <NumberField
                label="自动节流采样窗口"
                hint="用最近多少次请求判断成功率"
                value={config.web_crawler_autothrottle_window}
                onChange={(v) => patch({ web_crawler_autothrottle_window: v })}
                min={1}
              />
              <NumberField
                label="单帖超时（秒）"
                hint="0 表示不限制，默认 120"
                value={config.web_crawler_thread_timeout}
                onChange={(v) => patch({ web_crawler_thread_timeout: v })}
                min={0}
              />
              <NumberField
                label="单轮最多抓帖数"
                hint="0 表示不限制"
                value={config.web_crawler_max_threads_per_run}
                onChange={(v) => patch({ web_crawler_max_threads_per_run: v })}
                min={0}
              />
              <TextField
                label="浏览器标识（UA）"
                value={config.web_crawler_ua}
                onChange={(v) => patch({ web_crawler_ua: v })}
                placeholder="留空使用默认 UA"
              />
            </div>
          </div>

          <div>
            <div className="ios-group-title">列表与扫新</div>
            <div className="ios-group">
              <NumberField
                label="每板块列表页数"
                hint="深扫每轮最多翻这么多页"
                value={config.web_crawler_list_pages_per_board}
                onChange={(v) => patch({ web_crawler_list_pages_per_board: v })}
                min={1}
              />
              <NumberField
                label="扫新帖页数（全局）"
                hint="默认 20"
                value={config.web_crawler_manual_head_pages ?? 20}
                onChange={(v) => patch({ web_crawler_manual_head_pages: v })}
                min={1}
              />
              <NumberField
                label={`扫新帖页数（当前板块 ${config.active_board_fid || '—'}）`}
                hint="覆盖全局值；0 表示使用全局"
                value={
                  config.active_board_fid
                    ? (config.board_manual_head_pages?.[String(config.active_board_fid)] ?? 0)
                    : 0
                }
                onChange={(v) => {
                  const fid = String(config.active_board_fid || '').trim()
                  if (!fid) return
                  const map = { ...(config.board_manual_head_pages || {}) }
                  if (v > 0) map[fid] = v
                  else delete map[fid]
                  patch({ board_manual_head_pages: map })
                }}
                min={0}
              />
              <NumberField
                label="扫新帖早停页数"
                hint="连续这么多页都是旧帖就提前结束，默认 2"
                value={config.web_crawler_list_known_stop_pages ?? 2}
                onChange={(v) => patch({ web_crawler_list_known_stop_pages: v })}
                min={1}
              />
              <NumberField
                label="板块刷新间隔（小时）"
                hint="默认 12"
                value={config.web_crawler_board_refresh_hours}
                onChange={(v) => patch({ web_crawler_board_refresh_hours: v })}
                min={1}
              />
              <NumberField
                label="列表页总上限"
                hint="硬上限；0 表示不限"
                value={config.web_crawler_max_list_pages}
                onChange={(v) => patch({ web_crawler_max_list_pages: v })}
                min={0}
              />
            </div>
          </div>

          <div>
            <div className="ios-group-title">随机抓帖</div>
            <div className="ios-group">
              <NumberField
                label="随机 TID 下限"
                hint="默认 80000"
                value={config.web_crawler_random_tid_min ?? 80000}
                onChange={(v) => patch({ web_crawler_random_tid_min: v })}
                min={1}
              />
              <NumberField
                label="随机 TID 上限"
                hint="默认 500000"
                value={config.web_crawler_random_tid_max ?? 500000}
                onChange={(v) => patch({ web_crawler_random_tid_max: v })}
                min={1}
              />
              <NumberField
                label="单轮探测数"
                hint="每轮最多探测多少个 TID"
                value={config.web_crawler_random_tid_probe ?? 500}
                onChange={(v) => patch({ web_crawler_random_tid_probe: v })}
                min={1}
              />
              <NumberField
                label="目标入库数"
                hint="0 表示不限制"
                value={config.web_crawler_random_tid_import_target ?? 0}
                onChange={(v) => patch({ web_crawler_random_tid_import_target: v })}
                min={0}
              />
            </div>
          </div>

          <div>
            <div className="ios-group-title">凭据</div>
            <div className="ios-group">
              <TextField
                label="访问 Cookie"
                value={config.web_crawler_cookie || ''}
                onChange={(v) => patch({ web_crawler_cookie: v })}
                placeholder="留空表示不带 Cookie"
              />
              <TextField
                label="账号 Cookie（重爬占位用）"
                value={config.web_crawler_account_cookie || ''}
                onChange={(v) => patch({ web_crawler_account_cookie: v })}
                placeholder="可选"
              />
              <NumberField
                label="账号重爬每日上限（0=不限）"
                value={config.web_crawler_account_stub_daily_limit ?? 50}
                onChange={(v) => patch({ web_crawler_account_stub_daily_limit: v })}
                min={0}
              />
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="h-12 rounded-[12px] bg-[var(--brand)] text-[16px] font-semibold text-white disabled:opacity-50"
          >
            {saving ? '保存中…' : '保存论坛配置'}
          </button>
        </>
      ) : (
        <div className="card p-4 text-[13px] text-[var(--mute)]">该论坛尚未接入爬虫配置。</div>
      )}

      <div>
        <div className="ios-group-title">板块（{boards.length}）</div>
        <div className="ios-group">
          {boards.length === 0 ? (
            <div className="px-4 py-4 text-[13px] text-[var(--mute)]">暂无板块数据</div>
          ) : (
            boards.map((b, i) => {
              const key = boardKey(b)
              const enabled = enabledFids.has(key)
              const isActive = config?.active_board_fid === key || config?.active_board_fid === b.fid
              const cursor = config?.board_list_cursors?.[key] ?? config?.board_list_cursors?.[b.fid] ?? 0
              return (
                <div
                  key={key}
                  className={cn(
                    'flex items-center gap-2 px-4 py-3',
                    i > 0 && 'shadow-[inset_0_0.5px_0_0_var(--hairline)]',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[14px] text-[var(--ink)]">{boardLabel(b)}</span>
                      {isActive ? (
                        <span className="shrink-0 rounded-full bg-[rgba(0,122,255,0.1)] px-1.5 py-0.5 text-[10px] text-[var(--brand)]">
                          深扫中
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-[11px] text-[var(--mute)]">
                      {b.fid} · {b.primary_link || '—'}
                      {cursor ? ` · 游标 ${cursor}` : ''}
                    </p>
                  </div>
                  {cursor ? (
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void act(`cursor-${key}`, async () => {
                        const out = await clearBoardCursor(forumId, key)
                        return out.message || '游标已重置'
                      })}
                      className="shrink-0 rounded-full bg-[var(--ios-fill)] px-2 py-1 text-[11px] text-[var(--mute)] disabled:opacity-40"
                    >
                      重置游标
                    </button>
                  ) : null}
                  {!isActive && enabled ? (
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void act(`active-${key}`, async () => {
                        const out = await setActiveBoard(forumId, key)
                        return out.message || '已切换深扫板块'
                      })}
                      className="shrink-0 rounded-full bg-[var(--ios-fill)] px-2 py-1 text-[11px] text-[var(--ink)] disabled:opacity-40"
                    >
                      设为当前
                    </button>
                  ) : null}
                  <Toggle
                    checked={enabled}
                    disabled={!!busy}
                    label={`启用板块 ${boardLabel(b)}`}
                    onChange={(v) => toggleBoard(b, v)}
                  />
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
