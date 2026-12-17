'use client'

import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, Link2 } from 'lucide-react'
import { AppPush } from '@/components/ui/AppPush'
import { fetchForumRules } from '@/lib/api/forums'
import type { ForumRulesResponse, QueueBrowseKind } from '@/lib/api/types'
import type { TabRoute } from '@/shell'
import { makeHref } from '@/shell/nav/urlNav'
import { usePageHistory, useTabLocation, useTabUrlSync } from '@/shell/nav/useTabHistory'
import { cn } from '@/lib/utils'
import { CrawlerPanel } from './CrawlerPanel'
import { ForumDetail } from './ForumDetail'
import { ParseTestScreen } from './ParseTestScreen'
import { QueueScreen, queueTitle } from './QueueScreen'
import { useCrawlerStatus } from './useCrawlerStatus'

const SOURCES_TAB: TabRoute = '/sources'
const ROOT_HREF = makeHref(SOURCES_TAB)

type Stack =
  | { kind: 'hub' }
  | { kind: 'forum'; id: string }
  | { kind: 'parse-test' }
  | { kind: 'queue'; queueKind: QueueBrowseKind }

export function SourcesScreen() {
  const crawler = useCrawlerStatus()
  const [rules, setRules] = useState<ForumRulesResponse | null>(null)
  const [rulesLoading, setRulesLoading] = useState(true)
  const [stack, setStack] = useState<Stack>({ kind: 'hub' })

  const href =
    stack.kind === 'hub'
      ? ROOT_HREF
      : stack.kind === 'forum'
        ? makeHref(SOURCES_TAB, ['forum', stack.id])
        : stack.kind === 'queue'
          ? makeHref(SOURCES_TAB, ['queue', stack.queueKind])
          : makeHref(SOURCES_TAB, ['parse-test'])

  useTabUrlSync(SOURCES_TAB, href)
  useTabLocation(SOURCES_TAB, (route) => {
    const [head, sub] = route.segments
    if (head === 'forum' && sub) setStack({ kind: 'forum', id: sub })
    else if (head === 'queue' && sub) setStack({ kind: 'queue', queueKind: sub as QueueBrowseKind })
    else if (head === 'parse-test') setStack({ kind: 'parse-test' })
    else setStack({ kind: 'hub' })
  })
  const history = usePageHistory(SOURCES_TAB, ROOT_HREF, () => setStack({ kind: 'hub' }))

  const loadRules = useCallback(async () => {
    setRulesLoading(true)
    try {
      setRules(await fetchForumRules())
    } catch {
      // 顶部会显示错误提示
    } finally {
      setRulesLoading(false)
    }
  }, [])

  useEffect(() => {
    // 读取论坛列表属于 effect 的正当用途
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadRules()
  }, [loadRules])

  function open(next: Stack): void {
    setStack(next)
    history.push(
      next.kind === 'forum'
        ? makeHref(SOURCES_TAB, ['forum', next.id])
        : next.kind === 'queue'
          ? makeHref(SOURCES_TAB, ['queue', next.queueKind])
          : next.kind === 'parse-test'
            ? makeHref(SOURCES_TAB, ['parse-test'])
            : ROOT_HREF,
    )
  }

  if (stack.kind === 'forum') {
    return (
      <AppPush title={rules?.forums.find((f) => f.id === stack.id)?.name ?? '论坛配置'} onBack={() => history.back()}>
        <ForumDetail forumId={stack.id} onChanged={() => void loadRules()} />
      </AppPush>
    )
  }

  if (stack.kind === 'parse-test') {
    return (
      <AppPush title="解析测试" onBack={() => history.back()}>
        <ParseTestScreen />
      </AppPush>
    )
  }

  if (stack.kind === 'queue') {
    return (
      <AppPush title={queueTitle(stack.queueKind)} onBack={() => history.back()}>
        <QueueScreen key={stack.queueKind} kind={stack.queueKind} />
      </AppPush>
    )
  }

  const forums = rules?.forums ?? []

  return (
    <div className="app-hub">
      <header className="app-page-head">
        <div className="app-page-head__side" />
        <h1 className="app-page-title">采集来源</h1>
        <div className="app-page-head__side app-page-head__side--right">
          <button
            type="button"
            onClick={() => open({ kind: 'parse-test' })}
            className="flex items-center gap-1 rounded-full bg-[var(--ios-fill)] px-3 py-1.5 text-[12px] text-[var(--ink)]"
          >
            <Link2 size={13} />
            解析测试
          </button>
        </div>
      </header>

      <div className="app-hub__scroll">
        <div className="flex flex-col gap-4">
          <CrawlerPanel
            status={crawler.status}
            loading={crawler.loading}
            error={crawler.error}
            onRefresh={() => crawler.refresh()}
            onOpenQueue={(queueKind) => open({ kind: 'queue', queueKind })}
          />

          <div>
            <div className="ios-group-title">论坛与来源</div>
            {rulesLoading && forums.length === 0 ? (
              <div className="py-6 text-center text-[13px] text-[var(--mute)]">加载中…</div>
            ) : forums.length === 0 ? (
              <div className="card p-4 text-[13px] text-[var(--mute)]">暂无论坛来源</div>
            ) : (
              <div className="ios-group">
                {forums.map((f, i) => {
                  const cfg = rules?.forum_configs?.[f.id] ?? f.crawler_config
                  const focused = rules?.active_forum_id === f.id || rules?.focus_forum_id === f.id
                  const enabled = rules?.enabled_crawler_forum_ids?.includes(f.id)
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => open({ kind: 'forum', id: f.id })}
                      className={cn(
                        'flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left active:bg-[var(--ios-fill)]',
                        i > 0 && 'shadow-[inset_0_0.5px_0_0_var(--hairline)]',
                      )}
                    >
                      {f.icon_url ? (
                        <img
                          src={f.icon_url}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 shrink-0 rounded-[8px] object-contain"
                        />
                      ) : (
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--ios-fill)] text-[14px] font-semibold text-[var(--mute)]">
                          {f.name.slice(0, 1)}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[15px] font-medium text-[var(--ink)]">{f.name}</span>
                          {focused ? (
                            <span className="shrink-0 rounded-full bg-[rgba(0,122,255,0.1)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--brand)]">
                              调度焦点
                            </span>
                          ) : null}
                          {enabled ? (
                            <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600">
                              已启用
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-[12px] text-[var(--mute)]">
                          {f.board_count ?? f.boards.length ?? 0} 个板块
                          {cfg ? ` · 间隔 ${cfg.web_crawler_interval_minutes} 分钟 · 延迟 ${cfg.web_crawler_request_delay}s` : ''}
                          {f.status && f.status !== 'active' ? ` · ${f.status}` : ''}
                        </p>
                      </div>
                      <ChevronRight size={16} className="shrink-0 text-[var(--mute)]" />
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
        <div className="h-2" />
      </div>
    </div>
  )
}
