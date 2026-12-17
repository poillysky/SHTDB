'use client'

import { useMemo, useState, type FormEvent } from 'react'
import { AppCenterModal } from '@/components/ui/AppCenterModal'
import { useOverlay } from '@/components/overlay/OverlayContext'
import { importFromUrl } from '@/lib/api/importApi'
import type { ForumBoard, ForumItem } from '@/lib/api/types'
import { cn } from '@/lib/utils'

function dedupeBoards(boards: ForumBoard[]): ForumBoard[] {
  const byFid = new Map<string, ForumBoard>()
  for (const b of boards) {
    const fid = String(b.fid)
    if (!byFid.has(fid)) {
      byFid.set(fid, {
        ...b,
        name: b.board_name || b.name.split('-')[0] || b.name,
        key: fid,
        typeid: '',
      })
    }
  }
  return [...byFid.values()].sort(
    (a, b) => (a.priority ?? 50) - (b.priority ?? 50) || a.name.localeCompare(b.name, 'zh-CN'),
  )
}

/** 快速导入：粘贴帖子链接，自动抓取解析入库。 */
export function QuickImportModal({
  forums,
  onClose,
  onImported,
}: {
  forums: ForumItem[]
  onClose: () => void
  onImported: () => void
}) {
  const { toast } = useOverlay()
  const [url, setUrl] = useState('')
  const [forumId, setForumId] = useState('sehuatang')
  const [boardFid, setBoardFid] = useState('')
  const [busy, setBusy] = useState(false)

  const activeForum = forums.find((f) => f.id === forumId) ?? forums[0]
  const boards = useMemo(() => dedupeBoards(activeForum?.boards ?? []), [activeForum])

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault()
    const target = url.trim()
    if (!target) {
      toast('请输入帖子链接', 'warn')
      return
    }
    setBusy(true)
    try {
      const out = await importFromUrl({
        url: target,
        forum_id: forumId,
        board_fid: boardFid || undefined,
      })
      const summary = out.stub
        ? `${out.message || '已入库'}（占位）`
        : out.message || `已导入 ${out.count} 条`
      toast(summary, 'success')
      onImported()
      onClose()
    } catch (err) {
      toast(err instanceof Error ? err.message : '导入失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AppCenterModal
      open
      title="快速导入"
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
            type="submit"
            form="quick-import-form"
            disabled={busy}
            className="h-11 flex-1 rounded-[10px] bg-[var(--brand)] text-[16px] font-semibold text-white disabled:opacity-50"
          >
            {busy ? '抓取中…' : '开始导入'}
          </button>
        </div>
      }
    >
      <form id="quick-import-form" onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <p className="text-[12px] leading-relaxed text-[var(--mute)]">
          粘贴帖子链接并选择论坛，后端自动抓取解析并入库。
        </p>

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] text-[var(--mute)]">帖子链接</span>
          <textarea
            rows={2}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={busy}
            placeholder="https://…/thread-…html 或 read.php?tid=…"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
            className="w-full resize-none rounded-[10px] bg-[var(--ios-fill)] px-3 py-2.5 text-[14px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]"
          />
        </label>

        <div>
          <span className="text-[13px] text-[var(--mute)]">论坛</span>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {(forums.length ? forums : [{ id: 'sehuatang', name: '色花堂' } as ForumItem]).map((f) => (
              <button
                key={f.id}
                type="button"
                disabled={busy}
                onClick={() => {
                  setForumId(f.id)
                  setBoardFid('')
                }}
                className={cn(
                  'rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors',
                  forumId === f.id
                    ? 'bg-[var(--brand)] text-white'
                    : 'bg-[var(--ios-fill)] text-[var(--ink)]',
                )}
              >
                {f.name}
              </button>
            ))}
          </div>
        </div>

        {boards.length > 0 ? (
          <div>
            <span className="text-[13px] text-[var(--mute)]">板块（可选，空则自动识别）</span>
            <div className="mt-1.5 flex max-h-[140px] flex-wrap gap-1.5 overflow-y-auto">
              <button
                type="button"
                disabled={busy}
                onClick={() => setBoardFid('')}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[12px]',
                  boardFid === '' ? 'bg-[var(--brand)] text-white' : 'bg-[var(--ios-fill)] text-[var(--ink)]',
                )}
              >
                自动识别
              </button>
              {boards.map((b) => (
                <button
                  key={b.fid}
                  type="button"
                  disabled={busy}
                  onClick={() => setBoardFid(b.fid)}
                  className={cn(
                    'rounded-full px-2.5 py-1 text-[12px]',
                    boardFid === b.fid
                      ? 'bg-[var(--brand)] text-white'
                      : 'bg-[var(--ios-fill)] text-[var(--ink)]',
                  )}
                >
                  {b.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </form>
    </AppCenterModal>
  )
}
