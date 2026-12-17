import { buildQuery, request } from './client'
import type {
  RecrawlBatchResult,
  RecrawlItemResult,
  ResourceIdsResult,
  ResourceList,
  ResourceQuery,
} from './types'

export function listResources(query: ResourceQuery = {}) {
  return request<ResourceList>(
    'GET',
    `/api/resources/recent${buildQuery({
      page: query.page,
      page_size: query.page_size,
      source: query.source,
      board: query.board,
      result: query.result,
      forum: query.forum,
      q: query.q,
      include_facets: query.include_facets === undefined ? undefined : query.include_facets ? 1 : 0,
      include_total: query.include_total === undefined ? undefined : query.include_total ? 1 : 0,
      include_items: query.include_items === undefined ? undefined : query.include_items ? 1 : 0,
    })}`,
  )
}

export function listResourceIds(query: Omit<ResourceQuery, 'page' | 'page_size' | 'include_facets' | 'include_total' | 'include_items'> & { limit?: number }) {
  return request<ResourceIdsResult>(
    'GET',
    `/api/resources/ids${buildQuery({
      source: query.source,
      board: query.board,
      result: query.result,
      forum: query.forum,
      q: query.q,
      limit: query.limit,
    })}`,
  )
}

export function deleteResource(hash: string) {
  return request<{ message: string; hash: string; deleted: boolean }>(
    'POST',
    '/api/resources/delete',
    { hash },
  )
}

export function deleteResourcesBatch(hashes: string[]) {
  return request<{ message: string; deleted: number; missing: number; requested: number }>(
    'POST',
    '/api/resources/delete-batch',
    { hashes },
  )
}

export function recrawlResource(hash: string) {
  return request<{ message: string; result: RecrawlItemResult }>(
    'POST',
    '/api/resources/recrawl',
    { hash },
  )
}

export function recrawlResourcesBatch(hashes: string[]) {
  return request<{ message: string; result: RecrawlBatchResult }>(
    'POST',
    '/api/resources/recrawl-batch',
    { hashes },
  )
}
