'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useOverlay } from '@/components/overlay/OverlayContext'
import { AppCenterModal } from '@/components/ui/AppCenterModal'
import { EmptyState } from '@/components/ui/EmptyState'
import { fetchForumRules } from '@/lib/api/forums'
import {
  deleteResourcesBatch,
  recrawlResourcesBatch,
} from '@/lib/api/resources'
import type { ForumItem, ResourceItem } from '@/lib/api/types'
import { cn } from '@/lib/utils'
import { ResourceDetailModal } from './ResourceDetailModal'
import { QuickImportModal } from './QuickImportModal'
import {
  buildBoardFacetTree,
  formatBoardName,
  formatOutcome,
  formatSize,
  formatTime,
  RESULT_LABELS,
  resourceLinks,
} from './format'
import { useResources } from './useResources'

const RESULT_ORDER = ['magnet', 'ed2k', '115share', 'stub', 'failed', 'multi']

export function ResourcesScreen() {
  const { toast } = useOverlay()
  const res = useResources()
  const [forums, setForums] = useState<ForumItem[]>([])
  const [qInput, setQInput] = useState('')
  const [boardOpen, setBoardOpen] = useState(false)
  const [expandedParents, setExpandedParents] = useState<Set<string>>(() => new Set())
  const [detail, setDetail] = useState<ResourceItem | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [confirm, setConfirm] = useState<'delete' | 'recrawl' | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void fetchForumRules()
      .then((out) => setForums(out.forums))
      .catch(() => undefined)
  }, [])

  const boardTree = useMemo(() => buildBoardFacetTree(res.facets.boards ?? []), [res.facets.boards])

  const forumOptions = useMemo(() => {
    const fromFacets = res.facets.forums ?? []
    if (fromFacets.length) return fromFacets.map((f) => ({ id: f.id, name: f.name, count: f.count }))
    return forums.map((f) => ({ id: f.id, name: f.name, count: undefined as number | undefined }))
  }, [forums, res.facets.forums])

  function submitSearch(e: FormEvent): void {
    e.preventDefault()
    res.setFilters({ q: qInput.trim() })
  }

  async function runBatch(): Promise<void> {
    if (!confirm) return
    const hashes = res.selectedHashes()
    if (!hashes.length) {
      setConfirm(null)
      return
    }
    setBusy(true)
    try {
      if (confirm === 'delete') {
        const out = await deleteResourcesBatch(hashes)
        toast(out.message || `已删除 ${out.deleted} 条`, 'success')
      } else {
        const out = await recrawlResourcesBatch(hashes)
        const r = out.result
        toast(
          r.ok ? out.message || `已提交重爬（${r.queued ?? r.started ?? 0}）` : r.error || r.note || '重爬失败',
          r.ok ? 'success' : 'error',
        )
      }
      res.clearSelection()
      await res.reload({ silent: true })
    } catch (e) {
      toast(e instanceof Error ? e.message : '操作失败', 'error')
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }

  const hasSelection = res.selectedCount > 0

  return (
    <div className="app-hub">
      <header className="app-page-head">
        <div className="app-page-head__side" />
        <h1 className="app-page-title">资源库</h1>
        <div className="app-page-head__side app-page-head__side--right">
          <div className="header-actions-pill shrink-0">
            <button
              type="button"
              className="header-icon-btn"
              aria-label="刷新"
              onClick={() => void res.reload({ silent: true })}
            >
              <RefreshCw size={19} className={cn(res.loading && 'animate-spin')} />
            </button>
            <button
              type="button"
              className="header-icon-btn"
              aria-label="快速导入"
              onClick={() => setImportOpen(true)}
            >
              <Plus size={21} />
            </button>
          </div>
        </div>
      </header>

      <div className="flex shrink-0 flex-col gap-2 px-4 pb-2">
        <form
          onSubmit={submitSearch}
          className="flex items-center gap-2 rounded-[12px] bg-[var(--ios-fill)] px-3 py-2"
        >
          <Search size={16} className="shrink-0 text-[var(--mute)]" />
          <input
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            placeholder="搜索标题 / 文件名 / 判定"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]"
          />
          {qInput || res.filters.q ? (
            <button
              type="button"
              aria-label="清除搜索"
              onClick={() => {
                setQInput('')
                res.setFilters({ q: '' })
              }}
              className="shrink-0 text-[var(--mute)]"
            >
              <X size={15} />
            </button>
          ) : null}
        </form>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <FilterChip
            active={res.filters.forum === 'all'}
            label="全部论坛"
            onClick={() => res.setFilters({ forum: 'all' })}
          />
          {forumOptions.map((f) => (
            <FilterChip
              key={f.id}
              active={res.filters.forum === f.id}
              label={f.count != null ? `${f.name} ${f.count}` : f.name}
              onClick={() => res.setFilters({ forum: f.id })}
            />
          ))}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {['all', 'web', 'upload', 'telegram'].map((key) => {
            const count = res.facets.sources?.[key]
            if (key !== 'all' && !count) return null
            return (
              <FilterChip
                key={key}
                active={res.filters.source === key}
                label={
                  key === 'all'
                    ? '全部来源'
                    : key === 'web'
                      ? `爬虫${count ? ` ${count}` : ''}`
                      : key === 'upload'
                        ? `手动上传${count ? ` ${count}` : ''}`
                        : `Telegram${count ? ` ${count}` : ''}`
                }
                onClick={() => res.setFilters({ source: key })}
              />
            )
          })}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <FilterChip
            active={res.filters.result === 'all'}
            label="全部结果"
            onClick={() => res.setFilters({ result: 'all' })}
          />
          {RESULT_ORDER.map((key) => {
            const count = res.facets.results?.[key]
            if (!count && res.filters.result !== key) return null
            return (
              <FilterChip
                key={key}
                active={res.filters.result === key}
                label={`${RESULT_LABELS[key] ?? key}${count ? ` ${count}` : ''}`}
                onClick={() => res.setFilters({ result: key as never })}
              />
            )
          })}
        </div>

        {boardTree.length > 0 ? (
          <div>
            <button
              type="button"
              onClick={() => setBoardOpen((v) => !v)}
              className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--brand)]"
            >
              {boardOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              板块筛选
              {res.filters.board !== 'all' ? (
                <span className="rounded-full bg-[rgba(0,122,255,0.1)] px-2 py-0.5 text-[11px]">
                  {res.filters.board}
                </span>
              ) : null}
            </button>
            {boardOpen ? (
              <div className="mt-2 max-h-[220px] overflow-y-auto rounded-[12px] bg-[var(--ios-cell)] p-2">
                <button
                  type="button"
                  onClick={() => res.setFilters({ board: 'all' })}
                  className={cn(
                    'mb-1 w-full rounded-[8px] px-2.5 py-1.5 text-left text-[13px]',
                    res.filters.board === 'all'
                      ? 'bg-[rgba(0,122,255,0.1)] font-medium text-[var(--brand)]'
                      : 'text-[var(--ink)]',
                  )}
                >
                  全部板块
                </button>
                {boardTree.map((node) => {
                  const expanded = expandedParents.has(node.parent)
                  const active = res.filters.board === node.parent || node.self?.name === res.filters.board
                  return (
                    <div key={node.parent} className="mb-1">
                      <div className="flex items-center gap-1">
                        {node.children.length > 0 ? (
                          <button
                            type="button"
                            aria-label={expanded ? '收起子分类' : '展开子分类'}
                            onClick={() =>
                              setExpandedParents((prev) => {
                                const next = new Set(prev)
                                if (next.has(node.parent)) next.delete(node.parent)
                                else next.add(node.parent)
                                return next
                              })
                            }
                            className="flex h-7 w-6 shrink-0 items-center justify-center text-[var(--mute)]"
                          >
                            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                        ) : (
                          <span className="w-6 shrink-0" />
                        )}
                        <button
                          type="button"
                          onClick={() => res.setFilters({ board: node.self?.name || node.parent })}
                          className={cn(
                            'min-w-0 flex-1 truncate rounded-[8px] px-2 py-1.5 text-left text-[13px]',
                            active
                              ? 'bg-[rgba(0,122,255,0.1)] font-medium text-[var(--brand)]'
                              : 'text-[var(--ink)]',
                          )}
                        >
                          {node.parent}
                          <span className="ml-1 text-[11px] text-[var(--mute)]">{node.total}</span>
                        </button>
                      </div>
                      {expanded
                        ? node.children.map((child) => (
                            <button
                              key={child.name}
                              type="button"
                              onClick={() => res.setFilters({ board: child.name })}
                              className={cn(
                                'ml-7 block w-[calc(100%-28px)] truncate rounded-[8px] px-2 py-1.5 text-left text-[12px]',
                                res.filters.board === child.name
                                  ? 'bg-[rgba(0,122,255,0.1)] font-medium text-[var(--brand)]'
                                  : 'text-[var(--mute)]',
                              )}
                            >
                              {child.label}
                              <span className="ml-1 opacity-70">{child.count}</span>
                            </button>
                          ))
                        : null}
                    </div>
                  )
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {hasSelection ? (
          <div className="flex flex-wrap items-center gap-2 rounded-[12px] bg-[rgba(0,122,255,0.08)] px-3 py-2 text-[13px]">
            <span className="font-medium text-[var(--brand)]">
              已选 {res.selectedCount} 条{res.allMatch?.truncated ? '（已截断）' : ''}
            </span>
            <span className="flex-1" />
            {!res.allMatch ? (
              <button
                type="button"
                className="text-[var(--brand)]"
                onClick={() => void res.selectAllMatch().catch((e) => toast(e instanceof Error ? e.message : '全选失败', 'error'))}
              >
                全选筛选结果
              </button>
            ) : null}
            <button
              type="button"
              className="text-[var(--mute)]"
              onClick={res.clearSelection}
            >
              清空
            </button>
            <button
              type="button"
              className="flex items-center gap-1 rounded-full bg-[var(--ios-cell)] px-2.5 py-1 text-[var(--ink)]"
              onClick={() => setConfirm('recrawl')}
            >
              <RefreshCw size={13} />
              重爬
            </button>
            <button
              type="button"
              className="flex items-center gap-1 rounded-full bg-[var(--ios-cell)] px-2.5 py-1 text-red-500"
              onClick={() => setConfirm('delete')}
            >
              <Trash2 size={13} />
              删除
            </button>
          </div>
        ) : null}
      </div>

      <div className="app-hub__scroll">
        {res.error ? (
          <div className="mx-4 mt-4 rounded-[12px] bg-red-500/10 px-4 py-3 text-[13px] text-red-500">
            {res.error}
            <button
              type="button"
              className="ml-2 underline"
              onClick={() => void res.reload()}
            >
              重试
            </button>
          </div>
        ) : null}

        {res.loading && res.items.length === 0 ? (
          <div className="flex justify-center py-12 text-[13px] text-[var(--mute)]">加载中…</div>
        ) : res.items.length === 0 ? (
          <EmptyState art="search" title="暂无资源" hint="调整筛选条件，或点击右上角 + 快速导入帖子。" />
        ) : (
          <div className="ios-group">
            {res.items.map((item, i) => {
              const checked = res.allMatch != null || res.selected.has(item.id)
              const links = resourceLinks(item)
              return (
                <div
                  key={item.id}
                  className={cn(
                    'flex gap-3 px-4 py-3',
                    i > 0 && 'shadow-[inset_0_0.5px_0_0_var(--hairline)]',
                  )}
                >
                  <button
                    type="button"
                    aria-label={checked ? '取消选择' : '选择资源'}
                    onClick={() => res.toggleSelect(item)}
                    className={cn(
                      'mt-0.5 flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full border',
                      checked
                        ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                        : 'border-[var(--hairline)] text-transparent',
                    )}
                  >
                    <Check size={13} strokeWidth={3} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetail(item)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="line-clamp-2 text-[14px] font-medium leading-snug text-[var(--ink)]">
                      {item.title || item.filename || item.hash}
                    </p>
                    <p className="mt-1 truncate text-[12px] text-[var(--mute)]">
                      {formatBoardName(item.board_name, item.board_fid)} ·{' '}
                      {formatOutcome(item.link_kind, item.import_outcome)}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[var(--mute)]">
                      {RESULT_LABELS[item.link_kind] ?? item.link_kind} · {formatSize(item.size)} ·{' '}
                      {formatTime(item.updated_at || item.created_at)}
                      {item.extract_password ? ' · 有密码' : ''}
                      {links.length > 1 ? ` · ${links.length} 条链接` : ''}
                    </p>
                  </button>
                </div>
              )
            })}
          </div>
        )}

        {res.pages > 1 ? (
          <div className="flex items-center justify-center gap-4 py-4 text-[13px]">
            <button
              type="button"
              disabled={res.page <= 1 || res.loading}
              onClick={() => res.goPage(res.page - 1)}
              className="rounded-full bg-[var(--ios-fill)] px-3 py-1.5 text-[var(--ink)] disabled:opacity-40"
            >
              上一页
            </button>
            <span className="text-[var(--mute)]">
              第 {res.page} / {res.pages} 页 · 共 {res.total} 条
            </span>
            <button
              type="button"
              disabled={res.page >= res.pages || res.loading}
              onClick={() => res.goPage(res.page + 1)}
              className="rounded-full bg-[var(--ios-fill)] px-3 py-1.5 text-[var(--ink)] disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        ) : null}
        <div className="h-2" />
      </div>

      {detail ? (
        <ResourceDetailModal
          item={detail}
          onClose={() => setDetail(null)}
          onChanged={() => void res.reload({ silent: true })}
        />
      ) : null}

      {importOpen ? (
        <QuickImportModal
          forums={forums}
          onClose={() => setImportOpen(false)}
          onImported={() => void res.reload({ silent: true })}
        />
      ) : null}

      <AppCenterModal
        open={confirm !== null}
        title={confirm === 'delete' ? '删除资源' : '重爬资源'}
        onClose={() => {
          if (!busy) setConfirm(null)
        }}
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirm(null)}
              className="h-11 flex-1 rounded-[10px] bg-[var(--ios-fill)] text-[16px] font-medium text-[var(--ink)] disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void runBatch()}
              className={cn(
                'h-11 flex-1 rounded-[10px] text-[16px] font-semibold text-white disabled:opacity-50',
                confirm === 'delete' ? 'bg-red-500' : 'bg-[var(--brand)]',
              )}
            >
              {busy ? '处理中…' : confirm === 'delete' ? '确认删除' : '确认重爬'}
            </button>
          </div>
        }
      >
        <p className="text-[14px] leading-relaxed text-[var(--mute)]">
          {confirm === 'delete'
            ? `将删除已选的 ${res.selectedCount} 条资源（含同帖全部子资源），此操作不可恢复。`
            : `将重新抓取已选的 ${res.selectedCount} 条资源来源帖并覆盖更新，确定继续？`}
        </p>
      </AppCenterModal>
    </div>
  )
}

function FilterChip({
  active,
  label,
  onClick,
}: {
  active: boolean
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors',
        active ? 'bg-[var(--brand)] text-white' : 'bg-[var(--ios-fill)] text-[var(--ink)]',
      )}
    >
      {label}
    </button>
  )
}
