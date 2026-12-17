import { request } from './client'
import type { ImportFromUrlPayload, ImportFromUrlResult } from './types'

export function importFromUrl(body: ImportFromUrlPayload) {
  return request<ImportFromUrlResult>('POST', '/api/import/from-url', body)
}
