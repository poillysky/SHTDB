import { buildQuery, request } from './client'
import type {
  CrawlerStatus,
  QueueActionResult,
  QueueBrowseKind,
  QueueBrowseResult,
} from './types'

export function fetchCrawlerStatus(sinceId?: number) {
  return request<CrawlerStatus>(
    'GET',
    `/api/crawler/status${sinceId && sinceId > 0 ? `?since_id=${sinceId}` : ''}`,
  )
}

export function clearCrawlerActivity() {
  return request<{ message: string; deleted: number; activity: CrawlerStatus['activity'] }>(
    'POST',
    '/api/crawler/activity/clear',
    {},
  )
}

export function setCrawlerEnabled(enabled: boolean, forumId?: string) {
  return request<{ message: string; enabled: boolean; forum_id?: string }>(
    'PUT',
    '/api/crawler/enabled',
    forumId ? { enabled, forum_id: forumId } : { enabled },
  )
}

export function runCrawlerOnce(opts?: { forum_id?: string; max_threads?: number; persist?: boolean; scan_list?: boolean }) {
  return request<{ message: string; result: Record<string, unknown> }>(
    'POST',
    '/api/crawler/run',
    opts ?? {},
  )
}

export function startCrawlerLoop() {
  return request<{ message: string; looping: boolean }>('POST', '/api/crawler/loop/start', {})
}

export function stopCrawler() {
  return request<{
    message: string
    ok?: boolean
    was_running?: boolean
    forced?: boolean
    queue_preserved?: boolean
    running?: boolean
    looping?: boolean
  }>('POST', '/api/crawler/stop', {}, { timeoutMs: 15_000 })
}

export function startRandomTidLoop(opts?: {
  forum_id?: string
  count?: number
  tid_min?: number
  tid_max?: number
  scan_head_first?: boolean
}) {
  return request<{
    message: string
    looping: boolean
    loop_kind?: string
    probe?: number
    already?: boolean
    scan_head_first?: boolean
  }>('POST', '/api/crawler/random-tid/loop/start', {
    count: 500,
    scan_head_first: true,
    ...(opts ?? {}),
  })
}

export function recrawlAccountStubs(opts?: { forum_id?: string }) {
  return request<{
    message: string
    started?: boolean
    processed: number
    upgraded: number
    still_stub: number
    failed: number
    note?: string
  }>('POST', '/api/crawler/recrawl-stubs', opts ?? {})
}

export function retryAbnormalQueue() {
  return request<QueueActionResult>('POST', '/api/crawler/queue/retry-abnormal', {})
}

export function retrySoftAdQueue() {
  return request<QueueActionResult>('POST', '/api/crawler/queue/retry-soft-ad', {})
}

export function fetchQueueBrowse(params: {
  kind: QueueBrowseKind
  status?: string
  q?: string
  reason?: string
  limit?: number
  offset?: number
}) {
  return request<QueueBrowseResult>(
    'GET',
    `/api/crawler/queue/browse${buildQuery({
      kind: params.kind,
      status: params.status,
      q: params.q,
      reason: params.reason,
      limit: params.limit,
      offset: params.offset,
    })}`,
  )
}

export function requeueDiscardedTids(body: { tids: number[]; start_crawl?: boolean }) {
  return request<QueueActionResult>('POST', '/api/crawler/queue/discarded/requeue-tids', {
    tids: body.tids,
    start_crawl: body.start_crawl !== false,
  })
}

export function markFrameFailReviewed(body: { tids: number[]; undo?: boolean }) {
  return request<QueueActionResult>('POST', '/api/crawler/queue/frame-fail/mark-reviewed', {
    tids: body.tids,
    undo: Boolean(body.undo),
  })
}

export function recrawlFrameFailTids(body: { tids: number[]; start_crawl?: boolean }) {
  return request<QueueActionResult>('POST', '/api/crawler/queue/frame-fail/recrawl-tids', {
    tids: body.tids,
    start_crawl: body.start_crawl !== false,
  })
}
