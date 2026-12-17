'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, RefreshCw, Search, X } from 'lucide-react'
import { useOverlay } from '@/components/overlay/OverlayContext'
import {
  fetchQueueBrowse,
  markFrameFailReviewed,
  recrawlFrameFailTids,
  requeueDiscardedTids,
  retryAbnormalQueue,
} from '@/lib/api/crawler'
import type { QueueBrowseItem, QueueBrowseKind, QueueBrowseResult } from '@/lib/api/types'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 30

const KIND_TITLES: Record<QueueBrowseKind, string> = {
  ready: '正常队列',
  abnormal: '异常队列',
  discarded: '不合格队列',
  stubs: '未入库 / 占位',
  frame_fail: '结构失败',
}

export function queueTitle(kind: QueueBrowseKind): string {
  return KIND_TITLES[kind]
}

const STATUS_TABS: Record<string, Array<{ key: string; label: string }>> = {
  discarded: [
    { key: 'all', label: '全部' },
    { key: 'failed', label: '失败' },
    { key: 'skipped', label: '跳过' },
  ],
  frame_fail: [
    { key: 'all', label: '全部' },
    { key: 'structure', label: '结构' },
    { key: 'capacity', label: '容量' },
    { key: 'name', label: '名称' },
    { key: 'link', label: '链接' },
    { key: 'preview', label: '预览' },
    { key: 'review', label: '待复核' },
  ],
}

function itemTitle(item: QueueBrowseItem): string {
  return item.thread_title || item.title || item.hash || (item.tid ? `tid ${item.tid}` : item.url || '—')
}

function itemDetail(item: QueueBrowseItem): string {
  return (
    item.last_error ||
    item.outcome ||
    item.import_outcome ||
    item.reason_kind ||
    item.source_url ||
    item.url ||
    ''
  )
}

export function QueueScreen({ kind }: { kind: QueueBrowseKind }) {
  const { toast } = useOverlay()
  const tabs = STATUS_TABS[kind]
  const [status, setStatus] = useState('all')
  const [qInput, setQInput] = useState('')
  const [q, setQ] = useState('')
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState<QueueBrowseResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Set<number>>(() => new Set())
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const out = await fetchQueueBrowse({
        kind,
        status: tabs ? status : undefined,
        q: q || undefined,
        limit: PAGE_SIZE,
        offset,
      })
      setData(out)
    } catch (e) {
      toast(e instanceof Error ? e.message : '读取队列失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [kind, offset, q, status, tabs, toast])

  useEffect(() => {
    // 读取队列数据属于 effect 的正当用途
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  useEffect(() => {
    const t = window.setTimeout(() => {
      setOffset(0)
      setSelected(new Set())
      setQ(qInput.trim())
    }, 320)
    return () => window.clearTimeout(t)
  }, [qInput])

  function toggle(item: QueueBrowseItem): void {
    if (item.tid == null) return
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(item.tid as number)) next.delete(item.tid as number)
      else next.add(item.tid as number)
      return next
    })
  }

  async function act(key: string, fn: () => Promise<string>): Promise<void> {
    if (busy) return
    setBusy(key)
    try {
      const msg = await fn()
      toast(msg, 'success')
      setSelected(new Set())
      await load()
    } catch (e) {
      toast(e instanceof Error ? e.message : '操作失败', 'error')
    } finally {
      setBusy(null)
    }
  }

  const items = data?.items ?? []
  const total = data?.total ?? 0
  const canSelect = kind === 'discarded' || kind === 'frame_fail'
  const selectedTids = [...selected]

  return (
    <div className="flex flex-col gap-3 pb-8 pt-2">
      {tabs ? (
        <div className="seg">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setStatus(t.key)
                setOffset(0)
                setSelected(new Set())
              }}
              className={cn('seg__item', status === t.key ? 'seg__item--active' : 'text-[var(--mute)]')}
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex items-center gap-2 rounded-[12px] bg-[var(--ios-fill)] px-3 py-2">
        <Search size={16} className="shrink-0 text-[var(--mute)]" />
        <input
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          placeholder="搜索标题 / tid / 原因"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent text-[14px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]"
        />
        {qInput ? (
          <button type="button" aria-label="清除搜索" onClick={() => setQInput('')} className="shrink-0 text-[var(--mute)]">
            <X size={15} />
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] text-[var(--mute)]">共 {total} 条</span>
        <span className="flex-1" />
        {kind === 'abnormal' ? (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void act('retry', async () => {
              const out = await retryAbnormalQueue()
              return out.message || '已重试异常队列'
            })}
            className="rounded-full bg-[var(--ios-fill)] px-3 py-1.5 text-[12px] text-[var(--ink)] disabled:opacity-40"
          >
            重试异常队列
          </button>
        ) : null}
        {canSelect && selectedTids.length > 0 ? (
          <>
            <span className="text-[12px] font-medium text-[var(--brand)]">已选 {selectedTids.length}</span>
            {kind === 'discarded' ? (
              <button
                type="button"
                disabled={!!busy}
                onClick={() => void act('requeue', async () => {
                  const out = await requeueDiscardedTids({ tids: selectedTids })
                  return out.message || `已重新入队 ${out.requeued ?? 0} 条`
                })}
                className="rounded-full bg-[var(--brand)] px-3 py-1.5 text-[12px] text-white disabled:opacity-40"
              >
                {busy === 'requeue' ? '入队中…' : '重新入队'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => void act('review', async () => {
                    const out = await markFrameFailReviewed({ tids: selectedTids })
                    return out.message || `已标记复核 ${out.updated ?? 0} 条`
                  })}
                  className="rounded-full bg-[var(--ios-fill)] px-3 py-1.5 text-[12px] text-[var(--ink)] disabled:opacity-40"
                >
                  标记已复核
                </button>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => void act('recrawl', async () => {
                    const out = await recrawlFrameFailTids({ tids: selectedTids })
                    return out.message || `已提交重爬 ${out.queued ?? 0} 条`
                  })}
                  className="rounded-full bg-[var(--brand)] px-3 py-1.5 text-[12px] text-white disabled:opacity-40"
                >
                  重新抓取
                </button>
              </>
            )}
          </>
        ) : null}
      </div>

      {loading && !data ? (
        <div className="py-8 text-center text-[13px] text-[var(--mute)]">加载中…</div>
      ) : items.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-[var(--mute)]">队列为空</div>
      ) : (
        <div className="ios-group">
          {items.map((item, i) => {
            const tid = item.tid
            const checked = tid != null && selected.has(tid)
            return (
              <div
                key={`${tid ?? item.hash ?? item.url ?? i}-${i}`}
                className={cn(
                  'flex gap-2.5 px-4 py-3',
                  i > 0 && 'shadow-[inset_0_0.5px_0_0_var(--hairline)]',
                )}
              >
                {canSelect ? (
                  <button
                    type="button"
                    aria-label={checked ? '取消选择' : '选择'}
                    disabled={tid == null}
                    onClick={() => toggle(item)}
                    className={cn(
                      'mt-0.5 flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border disabled:opacity-30',
                      checked
                        ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                        : 'border-[var(--hairline)] text-transparent',
                    )}
                  >
                    <Check size={12} strokeWidth={3} />
                  </button>
                ) : null}
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-[13px] font-medium leading-snug text-[var(--ink)]">
                    {itemTitle(item)}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-[var(--mute)]">
                    {[tid != null ? `tid ${tid}` : item.hash, item.board_name, item.status]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {itemDetail(item) ? (
                    <p className="mt-0.5 line-clamp-2 break-all text-[11px] leading-relaxed text-[var(--mute)]">
                      {itemDetail(item)}
                    </p>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {total > PAGE_SIZE ? (
        <div className="flex items-center justify-center gap-4 py-2 text-[13px]">
          <button
            type="button"
            disabled={offset <= 0 || loading}
            onClick={() => setOffset((v) => Math.max(0, v - PAGE_SIZE))}
            className="rounded-full bg-[var(--ios-fill)] px-3 py-1.5 text-[var(--ink)] disabled:opacity-40"
          >
            上一页
          </button>
          <span className="text-[var(--mute)]">
            {offset + 1}–{Math.min(offset + items.length, total)} / {total}
          </span>
          <button
            type="button"
            disabled={offset + PAGE_SIZE >= total || loading}
            onClick={() => setOffset((v) => v + PAGE_SIZE)}
            className="rounded-full bg-[var(--ios-fill)] px-3 py-1.5 text-[var(--ink)] disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => void load()}
        className="mx-auto flex items-center gap-1.5 text-[12px] text-[var(--mute)]"
      >
        <RefreshCw size={13} className={cn(loading && 'animate-spin')} />
        刷新
      </button>
    </div>
  )
}
