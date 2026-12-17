import { getToken, request } from './client'
import type {
  BackupImportStartResult,
  BackupImportStatus,
  BackupStatus,
  DataOverviewResponse,
  ResetResult,
  SiteSettings,
} from './types'

export function fetchSiteSettings() {
  return request<SiteSettings>('GET', '/api/settings')
}

export function saveSiteSettings(body: Pick<SiteSettings, 'web_crawler_proxy' | 'search_frontend_url' | 'flaresolverr_url'>) {
  return request<SiteSettings & { message: string }>('PUT', '/api/settings', body)
}

export function fetchDataOverview() {
  return request<DataOverviewResponse>('GET', '/api/system/data-overview')
}

export function resetCrawlData(confirmText: string) {
  return request<ResetResult>('POST', '/api/system/reset-crawl', { confirm: confirmText })
}

export function resetResourceData(confirmText: string) {
  return request<ResetResult>('POST', '/api/system/reset-resources', { confirm: confirmText })
}

export function fetchBackupStatus() {
  return request<BackupStatus>('GET', '/api/system/backup')
}

export function saveBackupConfig(body: { enabled?: boolean; hour?: number; minute?: number }) {
  return request<BackupStatus>('PUT', '/api/system/backup', body)
}

export function runBackupNow() {
  return request<{
    message: string
    ok: boolean
    bytes?: number
    error?: string
    result?: Record<string, unknown>
  }>('POST', '/api/system/backup/run', {}, { timeoutMs: 600_000 })
}

export function fetchBackupImportStatus() {
  return request<BackupImportStatus>('GET', '/api/system/backup/import/status')
}

/** 上传备份文件（XHR 以便显示上传进度）。 */
export async function importBackupFile(
  file: File,
  opts?: { onProgress?: (pct: number) => void },
): Promise<BackupImportStartResult> {
  const form = new FormData()
  form.append('file', file)
  const token = getToken()

  const res = await new Promise<Response>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/system/backup/import')
    xhr.withCredentials = true
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable || !opts?.onProgress) return
      opts.onProgress(Math.min(15, Math.round((ev.loaded / ev.total) * 15)))
    }
    xhr.onload = () => {
      opts?.onProgress?.(15)
      resolve(
        new Response(xhr.responseText, {
          status: xhr.status,
          statusText: xhr.statusText,
          headers: { 'Content-Type': xhr.getResponseHeader('Content-Type') || 'application/json' },
        }),
      )
    }
    xhr.onerror = () => reject(new Error('网络错误：备份上传中断'))
    xhr.ontimeout = () => reject(new Error('上传超时：文件过大或反向代理超时过短'))
    xhr.timeout = 0
    xhr.send(form)
  })

  if (res.status === 401) throw new Error('未登录或登录已过期')
  if (!res.ok) {
    let message = '导入失败，请稍后重试'
    if (res.status === 413) message = '上传文件太大，被服务器拒绝'
    else if (res.status === 409) message = '正在备份或导入，请稍候再试'
    else {
      try {
        const data = (await res.json()) as { error?: { message?: string }; detail?: string; message?: string }
        message = data.error?.message || data.detail || data.message || message
      } catch {
        // 保留默认文案
      }
    }
    throw new Error(message)
  }
  return (await res.json()) as BackupImportStartResult
}
