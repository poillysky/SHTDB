'use client'

import { useState } from 'react'
import { Copy, ExternalLink, RefreshCw, Trash2 } from 'lucide-react'
import { AppCenterModal } from '@/components/ui/AppCenterModal'
import { useOverlay } from '@/components/overlay/OverlayContext'
import { deleteResource, recrawlResource } from '@/lib/api/resources'
import type { ResourceItem } from '@/lib/api/types'
import { cn } from '@/lib/utils'
import {
  copyText,
  formatBoardName,
  formatOutcome,
  formatSize,
  formatTime,
  RESULT_LABELS,
  resourceLinks,
} from './format'

const KIND_TONE: Record<string, string> = {
  magnet: 'bg-sky-500/15 text-sky-600',
  ed2k: 'bg-emerald-500/15 text-emerald-600',
  '115share': 'bg-violet-500/15 text-violet-600',
  stub: 'bg-amber-500/15 text-amber-600',
  failed: 'bg-red-500/15 text-red-500',
}

export function ResourceDetailModal({
  item,
  onClose,
  onChanged,
}: {
  item: ResourceItem
  onClose: () => void
  onChanged: () => void
}) {
  const { toast } = useOverlay()
  const [busy, setBusy] = useState<'recrawl' | 'delete' | null>(null)
  const links = resourceLinks(item)
  const assets = item.assets ?? []
  const previews = item.preview_images ?? []

  async function copy(text: string, label: string): Promise<void> {
    const ok = await copyText(text)
    toast(ok ? `${label}已复制` : '复制失败', ok ? 'success' : 'error')
  }

  async function onRecrawl(): Promise<void> {
    if (!item.source_url) return
    setBusy('recrawl')
    try {
      const out = await recrawlResource(item.hash)
      const r = out.result
      toast(r.ok ? out.message || '重爬完成' : r.error || r.note || '重爬失败', r.ok ? 'success' : 'error')
      onChanged()
    } catch (e) {
      toast(e instanceof Error ? e.message : '重爬失败', 'error')
    } finally {
      setBusy(null)
    }
  }

  async function onDelete(): Promise<void> {
    setBusy('delete')
    try {
      const out = await deleteResource(item.hash)
      toast(out.deleted ? '已删除' : '资源不存在', out.deleted ? 'success' : 'warn')
      onClose()
      onChanged()
    } catch (e) {
      toast(e instanceof Error ? e.message : '删除失败', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <AppCenterModal
      open
      title="资源详情"
      onClose={() => {
        if (!busy) onClose()
      }}
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!!busy || !item.source_url}
            onClick={() => void onRecrawl()}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--ios-fill)] text-[15px] font-medium text-[var(--ink)] disabled:opacity-40"
          >
            <RefreshCw size={15} />
            {busy === 'recrawl' ? '重爬中…' : '重爬'}
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void onDelete()}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-red-500 text-[15px] font-semibold text-white disabled:opacity-50"
          >
            <Trash2 size={15} />
            {busy === 'delete' ? '删除中…' : '删除'}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <p className="break-words text-[16px] font-semibold leading-snug text-[var(--ink)]">
            {item.title || item.filename || item.hash}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px]">
            <span
              className={cn(
                'rounded-full px-2 py-0.5 font-medium',
                KIND_TONE[item.link_kind] ?? 'bg-[var(--ios-fill)] text-[var(--mute)]',
              )}
            >
              {RESULT_LABELS[item.link_kind] ?? item.link_kind}
            </span>
            <span className="text-[var(--mute)]">
              {formatBoardName(item.board_name, item.board_fid)}
            </span>
            <span className="text-[var(--mute)]">· {formatSize(item.size)}</span>
            <span className="text-[var(--mute)]">· {formatTime(item.updated_at || item.created_at)}</span>
          </div>
        </div>

        <InfoGroup>
          <InfoRow label="判定" value={formatOutcome(item.link_kind, item.import_outcome)} />
          <InfoRow label="来源" value={item.forum_name || item.source_key || '—'} />
          <InfoRow label="来源类型" value={item.source_type || '—'} />
          <InfoRow label="文件名" value={item.filename || '—'} />
        </InfoGroup>

        {links.length > 0 ? (
          <div>
            <div className="ios-group-title">下载链接</div>
            <div className="ios-group">
              {links.map((link, i) => (
                <div
                  key={`${link.slice(0, 24)}-${i}`}
                  className={cn(
                    'flex items-center gap-2 px-4 py-3',
                    i > 0 && 'shadow-[inset_0_0.5px_0_0_var(--hairline)]',
                  )}
                >
                  <span className="min-w-0 flex-1 break-all text-[12px] leading-relaxed text-[var(--ink)]">
                    {link}
                  </span>
                  <button
                    type="button"
                    aria-label="复制链接"
                    onClick={() => void copy(link, '链接')}
                    className="shrink-0 text-[var(--brand)]"
                  >
                    <Copy size={15} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-[13px] text-[var(--mute)]">无下载链接（占位或解析失败）</p>
        )}

        {item.extract_password ? (
          <div className="ios-group flex items-center gap-2 px-4 py-3">
            <span className="shrink-0 text-[13px] text-[var(--mute)]">解压密码</span>
            <span className="min-w-0 flex-1 truncate font-mono text-[14px] text-[var(--ink)]">
              {item.extract_password}
            </span>
            <button
              type="button"
              aria-label="复制密码"
              onClick={() => void copy(item.extract_password || '', '密码')}
              className="shrink-0 text-[var(--brand)]"
            >
              <Copy size={15} />
            </button>
          </div>
        ) : null}

        {previews.length > 0 ? (
          <div>
            <div className="ios-group-title">预览图</div>
            <div className="grid grid-cols-2 gap-2">
              {previews.map((url) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="block overflow-hidden rounded-[10px] bg-[var(--ios-fill)]"
                >
                  <img
                    src={url}
                    alt="预览图"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-32 w-full object-cover"
                  />
                </a>
              ))}
            </div>
          </div>
        ) : null}

        {item.description ? (
          <div>
            <div className="ios-group-title">描述</div>
            <div className="ios-group p-4">
              <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[var(--ink)]">
                {item.description}
              </p>
            </div>
          </div>
        ) : null}

        {assets.length > 1 ? (
          <div>
            <div className="ios-group-title">同帖资源（{assets.length}）</div>
            <div className="ios-group">
              {assets.map((a, i) => (
                <div
                  key={a.hash}
                  className={cn(
                    'flex flex-col gap-0.5 px-4 py-3',
                    i > 0 && 'shadow-[inset_0_0.5px_0_0_var(--hairline)]',
                  )}
                >
                  <span className="truncate text-[13px] text-[var(--ink)]">
                    {a.filename || a.hash}
                  </span>
                  <span className="text-[11px] text-[var(--mute)]">
                    {RESULT_LABELS[a.link_kind] ?? a.link_kind} · {formatSize(a.size)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {item.source_url ? (
          <a
            href={item.source_url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 text-[13px] text-[var(--brand)]"
          >
            <ExternalLink size={14} />
            查看来源帖子
          </a>
        ) : null}
      </div>
    </AppCenterModal>
  )
}

function InfoGroup({ children }: { children: React.ReactNode }) {
  return <div className="ios-group">{children}</div>
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-3 px-4 py-2.5">
      <span className="w-[64px] shrink-0 text-[13px] text-[var(--mute)]">{label}</span>
      <span className="min-w-0 flex-1 break-words text-[13px] text-[var(--ink)]">{value}</span>
    </div>
  )
}
