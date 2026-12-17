'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Copy } from 'lucide-react'
import { useOverlay } from '@/components/overlay/OverlayContext'
import { fetchForumRules, parseForumThread } from '@/lib/api/forums'
import type { ForumBoard, ForumItem, ParseThreadResult } from '@/lib/api/types'
import { cn } from '@/lib/utils'
import { copyText, formatSize } from '@/features/resources/format'

function dedupeBoards(boards: ForumBoard[]): ForumBoard[] {
  const byFid = new Map<string, ForumBoard>()
  for (const b of boards) {
    const fid = String(b.fid)
    if (!byFid.has(fid)) {
      byFid.set(fid, { ...b, name: b.board_name || b.name.split('-')[0] || b.name, key: fid, typeid: '' })
    }
  }
  return [...byFid.values()].sort(
    (a, b) => (a.priority ?? 50) - (b.priority ?? 50) || a.name.localeCompare(b.name, 'zh-CN'),
  )
}

/** 帖子解析测试：默认不入库。 */
export function ParseTestScreen() {
  const { toast } = useOverlay()
  const [forums, setForums] = useState<ForumItem[]>([])
  const [forumId, setForumId] = useState('sehuatang')
  const [url, setUrl] = useState('')
  const [fid, setFid] = useState('')
  const [proxy, setProxy] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ParseThreadResult | null>(null)

  useEffect(() => {
    void fetchForumRules()
      .then((out) => {
        const list = out.forums.filter((f) => f.crawler_config || f.capabilities?.crawlable)
        setForums(list.length ? list : out.forums)
        const active = out.active_forum_id || out.site_crawler_forum_id || 'sehuatang'
        setForumId(active)
      })
      .catch(() => undefined)
  }, [])

  const activeForum = forums.find((f) => f.id === forumId) ?? forums[0]
  const boards = useMemo(() => dedupeBoards(activeForum?.boards ?? []), [activeForum])

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault()
    const target = url.trim()
    if (!target) {
      toast('请输入帖子 URL', 'warn')
      return
    }
    setBusy(true)
    setResult(null)
    try {
      const out = await parseForumThread(forumId, {
        url: target,
        fid: fid || undefined,
        proxy: proxy.trim() || undefined,
      })
      setResult(out)
      const hasLinks = Boolean(out.final_ed2k_count || out.final_magnet_count)
      toast(hasLinks ? '解析完成' : '解析完成（无链接）', hasLinks ? 'success' : 'warn')
    } catch (err) {
      toast(err instanceof Error ? err.message : '解析失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function copy(text: string, label: string): Promise<void> {
    const ok = await copyText(text)
    toast(ok ? `${label}已复制` : '复制失败', ok ? 'success' : 'error')
  }

  return (
    <div className="flex flex-col gap-4 pb-8 pt-2">
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] text-[var(--mute)]">帖子 URL</span>
          <textarea
            rows={2}
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={busy}
            placeholder="粘贴帖子链接（桌面或手机端均可）"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="w-full resize-none rounded-[10px] bg-[var(--ios-fill)] px-3 py-2.5 text-[14px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]"
          />
        </label>

        {forums.length > 1 ? (
          <div>
            <span className="text-[13px] text-[var(--mute)]">论坛</span>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {forums.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setForumId(f.id)
                    setFid('')
                  }}
                  className={cn(
                    'rounded-full px-3 py-1.5 text-[12px] font-medium',
                    forumId === f.id ? 'bg-[var(--brand)] text-white' : 'bg-[var(--ios-fill)] text-[var(--ink)]',
                  )}
                >
                  {f.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {boards.length > 0 ? (
          <div>
            <span className="text-[13px] text-[var(--mute)]">板块（可选）</span>
            <div className="mt-1.5 flex max-h-[120px] flex-wrap gap-1.5 overflow-y-auto">
              <button
                type="button"
                disabled={busy}
                onClick={() => setFid('')}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[12px]',
                  fid === '' ? 'bg-[var(--brand)] text-white' : 'bg-[var(--ios-fill)] text-[var(--ink)]',
                )}
              >
                自动识别
              </button>
              {boards.map((b) => (
                <button
                  key={b.fid}
                  type="button"
                  disabled={busy}
                  onClick={() => setFid(b.fid)}
                  className={cn(
                    'rounded-full px-2.5 py-1 text-[12px]',
                    fid === b.fid ? 'bg-[var(--brand)] text-white' : 'bg-[var(--ios-fill)] text-[var(--ink)]',
                  )}
                >
                  {b.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] text-[var(--mute)]">代理覆盖（可选）</span>
          <input
            value={proxy}
            onChange={(e) => setProxy(e.target.value)}
            disabled={busy}
            placeholder="留空则用系统设置"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="rounded-[10px] bg-[var(--ios-fill)] px-3 py-2.5 text-[14px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]"
          />
        </label>

        <button
          type="submit"
          disabled={busy}
          className="h-12 rounded-[12px] bg-[var(--brand)] text-[16px] font-semibold text-white disabled:opacity-50"
        >
          {busy ? '解析中…' : '开始解析'}
        </button>
      </form>

      {busy ? (
        <div className="py-8 text-center text-[13px] text-[var(--mute)]">抓取正文中，请稍候…</div>
      ) : result ? (
        <div className="flex flex-col gap-4">
          <div className="card p-4">
            <p className="break-words text-[16px] font-semibold text-[var(--ink)]">
              {result.title || '（无标题）'}
            </p>
            <p className="mt-1 text-[12px] text-[var(--mute)]">
              {result.import_verdict || result.import_outcome || '—'}
              {result.final_ed2k_count != null ? ` · ED2K ${result.final_ed2k_count}` : ''}
              {result.final_magnet_count != null ? ` · 磁力 ${result.final_magnet_count}` : ''}
            </p>
          </div>

          {result.description ? (
            <div>
              <div className="ios-group-title">简介</div>
              <div className="ios-group p-4">
                <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[var(--ink)]">
                  {result.description}
                </p>
              </div>
            </div>
          ) : null}

          <LinkList title="ED2K 链接" links={result.ed2k_links ?? []} onCopy={copy} />
          <LinkList title="磁力链接" links={result.magnet_links ?? []} onCopy={copy} />

          {result.extract_password ? (
            <div className="ios-group flex items-center gap-2 px-4 py-3">
              <span className="shrink-0 text-[13px] text-[var(--mute)]">解压密码</span>
              <span className="min-w-0 flex-1 truncate font-mono text-[14px] text-[var(--ink)]">
                {result.extract_password}
              </span>
              <button
                type="button"
                aria-label="复制密码"
                onClick={() => void copy(result.extract_password || '', '密码')}
                className="shrink-0 text-[var(--brand)]"
              >
                <Copy size={15} />
              </button>
            </div>
          ) : null}

          {(result.preview_images ?? []).length > 0 ? (
            <div>
              <div className="ios-group-title">预览图</div>
              <div className="grid grid-cols-2 gap-2">
                {(result.preview_images ?? []).map((u) => (
                  <a key={u} href={u} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-[10px] bg-[var(--ios-fill)]">
                    <img src={u} alt="预览图" loading="lazy" referrerPolicy="no-referrer" className="h-32 w-full object-cover" />
                  </a>
                ))}
              </div>
            </div>
          ) : null}

          {(result.warnings ?? []).length > 0 ? (
            <div className="rounded-[12px] bg-amber-500/10 px-4 py-3 text-[12px] text-amber-700">
              {(result.warnings ?? []).map((w) => (
                <p key={w}>{w}</p>
              ))}
            </div>
          ) : null}

          {result.size != null ? (
            <p className="text-[12px] text-[var(--mute)]">大小：{formatSize(Number(result.size))}</p>
          ) : null}
        </div>
      ) : (
        <div className="py-8 text-center text-[13px] text-[var(--mute)]">
          输入帖子链接后点击「开始解析」查看结果
        </div>
      )}
    </div>
  )
}

function LinkList({
  title,
  links,
  onCopy,
}: {
  title: string
  links: string[]
  onCopy: (text: string, label: string) => Promise<void>
}) {
  if (!links.length) return null
  return (
    <div>
      <div className="ios-group-title">
        {title}（{links.length}）
      </div>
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
              onClick={() => void onCopy(link, '链接')}
              className="shrink-0 text-[var(--brand)]"
            >
              <Copy size={15} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
