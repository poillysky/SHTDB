import { request } from './client'

export interface ExportResult {
  message: string
  id: number
  filename: string
  path: string
  base_name: string
  scope: string
  mode: string
  row_count: number
  bytes: number
  sha256: string
  published: boolean
  release_tag: string | null
  release_url: string | null
}

export interface PublishResult {
  message: string
  tag: string
  release_url: string
  asset_url: string
  filename: string
  bytes: number
}

export interface ExportRun {
  id: number
  scope: string
  mode: string
  base_name: string
  row_count: number
  bytes: number
  sha256: string | null
  status: string
  error: string | null
  release_tag: string | null
  release_url: string | null
  published_at: string | null
  started_at: string
  finished_at: string | null
}

export function runExport(body: { scope?: string; mode?: 'full' | 'recent30d'; publish?: boolean }) {
  return request<ExportResult>('POST', '/api/export/run', body, { timeoutMs: 600_000 })
}

export function listExportRuns() {
  return request<{ runs: ExportRun[] }>('GET', '/api/export/runs')
}

export function publishExportRun(id: number) {
  return request<PublishResult>('POST', `/api/export/runs/${id}/publish`, {}, { timeoutMs: 600_000 })
}
