'use client'

import { useState } from 'react'
import { RefreshCw, Square, Play, Trash2 } from 'lucide-react'
import { useOverlay } from '@/components/overlay/OverlayContext'
import { Toggle } from '@/components/ui/Toggle'
import {
  clearCrawlerActivity,
  recrawlAccountStubs,
  retryAbnormalQueue,
  retrySoftAdQueue,
  runCrawlerOnce,
  startCrawlerLoop,
  startRandomTidLoop,
  stopCrawler,
  setCrawlerEnabled,
} from '@/lib/api/crawler'
import type { CrawlerStatus, QueueBrowseKind } from '@/lib/api/types'
import { cn } from '@/lib/utils'

function formatWhen(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function Metric({
  label,
  value,
  tone,
  onClick,
}: {
  label: string
  value: string | number
  tone?: 'blue' | 'amber' | 'red' | 'green'
  onClick?: () => void
}) {
  const color =
    tone === 'blue'
      ? 'text-[var(--brand)]'
      : tone === 'amber'
        ? 'text-amber-600'
        : tone === 'red'
          ? 'text-red-500'
          : tone === 'green'
            ? 'text-emerald-600'
            : 'text-[var(--ink)]'
  const Comp = onClick ? 'button' : 'div'
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'card flex flex-col items-center justify-center gap-1 py-3',
        onClick && 'active:opacity-70',
      )}
    >
      <span className={cn('text-[20px] font-semibold leading-none tabular-nums', color)}>
        {value}
      </span>
      <span className="text-[12px] text-[var(--mute)]">{label}</span>
    </Comp>
  )
}

export function CrawlerPanel({
  status,
  loading,
  error,
  onRefresh,
  onOpenQueue,
}: {
  status: CrawlerStatus | null
  loading: boolean
  error: string
  onRefresh: () => Promise<void>
  onOpenQueue: (kind: QueueBrowseKind) => void
}) {
  const { toast } = useOverlay()
  const [busy, setBusy] = useState<string | null>(null)

  const enabled = !!status?.enabled
  const running = !!status?.running
  const looping = !!status?.looping
  const stopping = !!status?.stopping
  const metrics = status?.metrics ?? {}
  const queue = status?.queue ?? {}
  const randomActive = !!status?.random_progress?.active || (looping && status?.loop_kind === 'random_tid')
  const forumId = status?.forum_id || status?.active_forum_id

  const ready = Number(metrics.queue_ready ?? queue.ready ?? 0)
  const abnormal = Number(metrics.queue_abnormal ?? queue.abnormal ?? 0)
  const discarded = Number(metrics.discarded_total ?? status?.discarded?.total ?? 0)
  const frameFail = Number(metrics.frame_fail_total ?? 0)
  const stubRemaining = Number(metrics.stub_remaining ?? metrics.stub_budget ?? 0)
  const randomProbed = Number(status?.random_progress?.probed ?? metrics.random_probed ?? 0)
  const randomBudget = Number(status?.random_progress?.probe_budget ?? metrics.random_budget ?? 500)
  const importsPerMin = Number(status?.import_rate?.per_minute ?? metrics.imports_per_minute ?? 0)
  const delay = status?.throttle?.fetch_delay_current ?? status?.request_delay

  async function act(key: string, fn: () => Promise<string>): Promise<void> {
    if (busy) return
    setBusy(key)
    try {
      const message = await fn()
      if (message) toast(message, 'success')
      await onRefresh()
    } catch (e) {
      toast(e instanceof Error ? e.message : '操作失败', 'error')
    } finally {
      setBusy(null)
    }
  }

  function toggleDeep(next: boolean): void {
    if (next && randomActive) {
      toast('请先关闭「扫新随机」', 'warn')
      return
    }
    void act('deep', async () => {
      if (next) {
        await setCrawlerEnabled(true, forumId || undefined)
        await startCrawlerLoop()
        return '连续深扫已开启'
      }
      const out = await stopCrawler()
      return out.forced ? '已强制停止 · 队列已保留' : '已停止 · 队列已保留'
    })
  }

  function toggleRandom(next: boolean): void {
    if (next && (enabled || (looping && status?.loop_kind !== 'random_tid'))) {
      toast('请先关闭「连续深扫」', 'warn')
      return
    }
    void act('random', async () => {
      if (next) {
        const out = await startRandomTidLoop({
          count: 500,
          scan_head_first: true,
          ...(forumId ? { forum_id: forumId } : {}),
        })
        return out.message === 'already' ? `随机已在运行 · 每轮 ${out.probe ?? 500}` : '扫新随机已启动'
      }
      await stopCrawler()
      return '扫新随机已关闭'
    })
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="card flex items-center gap-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'h-2 w-2 shrink-0 rounded-full',
                running ? 'bg-emerald-500' : enabled || looping ? 'bg-sky-500' : 'bg-slate-300',
              )}
            />
            <span className="text-[16px] font-semibold text-[var(--ink)]">
              {status?.active_forum_name || forumId || '爬虫'}
            </span>
          </div>
          <p className="mt-1 truncate text-[12px] text-[var(--mute)]">
            {loading && !status
              ? '读取状态中…'
              : stopping
                ? '正在停止…'
                : running
                  ? `运行中 · ${status?.phase || '处理中'}`
                  : looping
                    ? `连续调度中 · ${status?.loop_kind || 'deep'}`
                    : enabled
                      ? '已开启 · 等待执行'
                      : '空闲'}
            {status?.last_finished_at ? ` · 上次 ${formatWhen(status.last_finished_at)}` : ''}
          </p>
        </div>
        <button
          type="button"
          aria-label="刷新状态"
          onClick={() => void onRefresh()}
          className="header-icon-btn"
        >
          <RefreshCw size={17} className={cn(loading && 'animate-spin')} />
        </button>
      </div>

      {error ? (
        <div className="rounded-[12px] bg-red-500/10 px-4 py-2.5 text-[12px] text-red-500">{error}</div>
      ) : null}

      <div className="ios-group">
        <div className="flex min-h-[52px] items-center gap-3 px-4">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] text-[var(--ink)]">连续深扫</p>
            <p className="text-[11px] text-[var(--mute)]">按启用板块游标持续深扫</p>
          </div>
          <Toggle checked={enabled} disabled={!!busy || stopping} label="连续深扫" onChange={toggleDeep} />
        </div>
        <div className="flex min-h-[52px] items-center gap-3 px-4 shadow-[inset_0_0.5px_0_0_var(--hairline)]">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] text-[var(--ink)]">扫新随机</p>
            <p className="text-[11px] text-[var(--mute)]">先扫新帖入队，再持续随机抓帖</p>
          </div>
          <Toggle checked={randomActive} disabled={!!busy || stopping} label="扫新随机" onChange={toggleRandom} />
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          disabled={!!busy || enabled || looping || running || stopping}
          onClick={() =>
            void act('run', async () => {
              const out = await runCrawlerOnce(forumId ? { forum_id: forumId } : undefined)
              const r = out.result || {}
              if (r.skipped) return `跳过：${String(r.reason || '本轮未执行')}`
              if (r.ok === false) throw new Error(String(r.error || r.reason || '本轮失败'))
              return `完成：新帖 ${r.enqueued ?? r.discovered ?? 0} · 入库 ${r.imports ?? 0}`
            })
          }
          className="flex h-11 items-center justify-center gap-1.5 rounded-[12px] bg-[var(--brand)] text-[14px] font-medium text-white disabled:opacity-40"
        >
          <Play size={15} />
          运行一次
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void act('stop', async () => {
            const out = await stopCrawler()
            return out.forced ? '已强制停止 · 队列已保留' : '已停止 · 队列已保留'
          })}
          className="flex h-11 items-center justify-center gap-1.5 rounded-[12px] bg-[var(--ios-fill)] text-[14px] font-medium text-[var(--ink)] disabled:opacity-40"
        >
          <Square size={14} />
          停止
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void act('stubs', async () => {
            const out = await recrawlAccountStubs(forumId ? { forum_id: forumId } : undefined)
            return out.message || `重爬占位：升级 ${out.upgraded} / 处理 ${out.processed}`
          })}
          className="col-span-2 flex h-11 items-center justify-center rounded-[12px] bg-[var(--ios-fill)] text-[14px] font-medium text-[var(--ink)] disabled:opacity-40"
        >
          {busy === 'stubs' ? '重爬中…' : '重爬占位资源'}
        </button>
      </div>

      <div>
        <div className="ios-group-title">队列概览</div>
        <div className="grid grid-cols-3 gap-2">
          <Metric label="正常队列" value={ready} tone="blue" onClick={() => onOpenQueue('ready')} />
          <Metric label="异常帖" value={abnormal} tone={abnormal ? 'red' : undefined} onClick={() => onOpenQueue('abnormal')} />
          <Metric label="未入库" value={stubRemaining} tone="amber" onClick={() => onOpenQueue('stubs')} />
          <Metric label="不合格" value={discarded} onClick={() => onOpenQueue('discarded')} />
          <Metric label="结构失败" value={frameFail} onClick={() => onOpenQueue('frame_fail')} />
          <Metric label="入库速度" value={`${importsPerMin}/分`} tone="green" />
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Metric label="随机进度" value={`${randomProbed}/${randomBudget}`} />
          <Metric label="请求延迟" value={delay != null ? `${delay}s` : '—'} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void act('abnormal', async () => {
            const out = await retryAbnormalQueue()
            return out.message || '已重试异常队列'
          })}
          className="rounded-full bg-[var(--ios-fill)] px-3 py-1.5 text-[12px] text-[var(--ink)] disabled:opacity-40"
        >
          重试异常队列
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void act('soft', async () => {
            const out = await retrySoftAdQueue()
            return out.message || '已重试软广队列'
          })}
          className="rounded-full bg-[var(--ios-fill)] px-3 py-1.5 text-[12px] text-[var(--ink)] disabled:opacity-40"
        >
          重试软广队列
        </button>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <div className="ios-group-title">活动日志</div>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void act('clear', async () => {
              const out = await clearCrawlerActivity()
              return out.message || '活动日志已清空'
            })}
            className="flex items-center gap-1 text-[12px] text-[var(--mute)] disabled:opacity-40"
          >
            <Trash2 size={13} />
            清空
          </button>
        </div>
        <div className="ios-group max-h-[220px] overflow-y-auto">
          {(status?.activity ?? []).length === 0 ? (
            <div className="px-4 py-4 text-[13px] text-[var(--mute)]">暂无活动日志</div>
          ) : (
            (status?.activity ?? []).map((a, i) => (
              <div
                key={`${a.id ?? a.t}-${i}`}
                className={cn(
                  'flex gap-2 px-4 py-2.5 text-[12px]',
                  i > 0 && 'shadow-[inset_0_0.5px_0_0_var(--hairline)]',
                )}
              >
                <span className="shrink-0 tabular-nums text-[var(--mute)]">{a.t}</span>
                <span className="min-w-0 flex-1 break-words text-[var(--ink)]">{a.msg}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
