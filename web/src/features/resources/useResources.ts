'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { listResourceIds, listResources } from '@/lib/api/resources'
import type {
  ResourceFacets,
  ResourceIdsResult,
  ResourceItem,
  ResultFilter,
} from '@/lib/api/types'

export const PAGE_SIZE = 30

export interface ResourceFilters {
  forum: string
  source: string
  board: string
  result: ResultFilter
  q: string
}

const EMPTY_FILTERS: ResourceFilters = {
  forum: 'all',
  source: 'all',
  board: 'all',
  result: 'all',
  q: '',
}

const EMPTY_FACETS: ResourceFacets = { sources: {}, boards: [], forums: [], results: {} }

export function useResources() {
  const [filters, setFiltersState] = useState<ResourceFilters>(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [items, setItems] = useState<ResourceItem[]>([])
  const [total, setTotal] = useState(0)
  const [pages, setPages] = useState(1)
  const [facets, setFacets] = useState<ResourceFacets>(EMPTY_FACETS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  /** 勾选（跨页保留）；全选筛选结果时用 allMatch 覆盖 */
  const [selected, setSelected] = useState<Map<number, ResourceItem>>(() => new Map())
  const [allMatch, setAllMatch] = useState<ResourceIdsResult | null>(null)

  const reqSeq = useRef(0)
  const filterKeyRef = useRef('')
  const totalRef = useRef(0)

  const load = useCallback(
    async (nextFilters: ResourceFilters, nextPage: number, opts?: { silent?: boolean }) => {
      const seq = ++reqSeq.current
      const key = `${nextFilters.forum}|${nextFilters.source}|${nextFilters.board}|${nextFilters.result}|${nextFilters.q}`
      const filterChanged = filterKeyRef.current !== key
      if (!opts?.silent) setLoading(true)
      setError('')
      try {
        const data = await listResources({
          page: nextPage,
          page_size: PAGE_SIZE,
          forum: nextFilters.forum === 'all' ? undefined : nextFilters.forum,
          source: nextFilters.source === 'all' ? undefined : nextFilters.source,
          board: nextFilters.board === 'all' ? undefined : nextFilters.board,
          result: nextFilters.result === 'all' ? undefined : nextFilters.result,
          q: nextFilters.q.trim() || undefined,
          include_items: true,
          include_facets: filterChanged,
          include_total: filterChanged,
        })
        if (seq !== reqSeq.current) return
        setItems(data.items)
        setPage(nextPage)
        if (filterChanged) {
          filterKeyRef.current = key
          if (data.facets) setFacets(data.facets)
          if (data.total != null) {
            totalRef.current = data.total
            setTotal(data.total)
            setPages(Math.max(1, data.pages ?? Math.ceil(data.total / PAGE_SIZE)))
          }
          // 筛选变化时清空勾选
          setSelected(new Map())
          setAllMatch(null)
        } else if (data.total != null) {
          totalRef.current = data.total
          setTotal(data.total)
          setPages(Math.max(1, data.pages ?? Math.ceil(data.total / PAGE_SIZE)))
        } else {
          setTotal(totalRef.current)
          setPages(Math.max(1, Math.ceil(totalRef.current / PAGE_SIZE)))
        }
      } catch (e) {
        if (seq !== reqSeq.current) return
        setError(e instanceof Error ? e.message : '加载资源失败')
      } finally {
        if (seq === reqSeq.current) setLoading(false)
      }
    },
    [],
  )

  const filtersRef = useRef(filters)

  useEffect(() => {
    filtersRef.current = filters
  }, [filters])

  const reload = useCallback(
    (opts?: { silent?: boolean }) => load(filtersRef.current, 1, opts),
    [load],
  )

  useEffect(() => {
    // 首屏加载属于 effect 的正当用途
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(EMPTY_FILTERS, 1)
  }, [load])

  const setFilters = useCallback(
    (patch: Partial<ResourceFilters>) => {
      const prev = filtersRef.current
      const next = { ...prev, ...patch }
      // 切换论坛/来源时清掉已选板块（板块名跨论坛不通用）
      if (patch.forum !== undefined && patch.forum !== prev.forum) next.board = 'all'
      if (patch.source !== undefined && patch.source !== prev.source) next.board = 'all'
      filtersRef.current = next
      setFiltersState(next)
      void load(next, 1)
    },
    [load],
  )

  const goPage = useCallback(
    (nextPage: number) => {
      if (nextPage < 1) return
      void load(filtersRef.current, nextPage)
    },
    [load],
  )

  const toggleSelect = useCallback((item: ResourceItem) => {
    setAllMatch(null)
    setSelected((prev) => {
      const next = new Map(prev)
      if (next.has(item.id)) next.delete(item.id)
      else next.set(item.id, item)
      return next
    })
  }, [])

  const clearSelection = useCallback(() => {
    setSelected(new Map())
    setAllMatch(null)
  }, [])

  const selectAllMatch = useCallback(async () => {
    const f = filtersRef.current
    const out = await listResourceIds({
      forum: f.forum === 'all' ? undefined : f.forum,
      source: f.source === 'all' ? undefined : f.source,
      board: f.board === 'all' ? undefined : f.board,
      result: f.result === 'all' ? undefined : f.result,
      q: f.q.trim() || undefined,
    })
    setSelected(new Map())
    setAllMatch(out)
  }, [])

  const selectedHashes = useCallback((): string[] => {
    if (allMatch) return allMatch.hashes
    const hashes = new Set<string>()
    for (const item of selected.values()) {
      for (const h of item.hashes?.length ? item.hashes : [item.hash]) hashes.add(h)
    }
    return [...hashes]
  }, [allMatch, selected])

  const selectedCount = allMatch ? allMatch.count : selected.size

  return {
    filters,
    setFilters,
    page,
    pages,
    total,
    items,
    facets,
    loading,
    error,
    reload,
    goPage,
    selected,
    allMatch,
    selectedCount,
    toggleSelect,
    clearSelection,
    selectAllMatch,
    selectedHashes,
  }
}
