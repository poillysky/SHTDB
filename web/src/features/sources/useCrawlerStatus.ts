'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchCrawlerStatus } from '@/lib/api/crawler'
import type { CrawlerStatus } from '@/lib/api/types'

const MAX_ACTIVITY = 120

/** 轮询爬虫状态；后台标签页暂停轮询，回前台立即刷新。 */
export function useCrawlerStatus(pollMs = 5000) {
  const [status, setStatus] = useState<CrawlerStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const sinceRef = useRef(0)
  const seqRef = useRef(0)

  const refresh = useCallback(async (opts?: { silent?: boolean }) => {
    const seq = ++seqRef.current
    try {
      const since = sinceRef.current
      const next = await fetchCrawlerStatus(since > 0 ? since : undefined)
      if (seq !== seqRef.current) return
      const latest = Number(next.latest_activity_id || 0)
      setStatus((prev) => {
        if (since > 0 && prev?.activity?.length) {
          const incoming = next.activity ?? []
          if (incoming.length) {
            const seen = new Set<number>()
            const merged: CrawlerStatus['activity'] = []
            for (const row of [...incoming, ...prev.activity]) {
              const id = Number(row.id || 0)
              if (id > 0) {
                if (seen.has(id)) continue
                seen.add(id)
              }
              merged.push(row)
              if (merged.length >= MAX_ACTIVITY) break
            }
            return { ...next, activity: merged }
          }
          return { ...next, activity: prev.activity }
        }
        return next
      })
      if (latest > 0) sinceRef.current = latest
      setError('')
    } catch (e) {
      if (seq !== seqRef.current) return
      if (!opts?.silent) setError(e instanceof Error ? e.message : '读取爬虫状态失败')
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'hidden') return
      void refresh()
    }
    tick()
    const timer = window.setInterval(tick, pollMs)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [pollMs, refresh])

  return { status, loading, error, refresh }
}
