'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useOverlay } from '@/components/overlay/OverlayContext'
import { AppCenterModal } from '@/components/ui/AppCenterModal'
import { Toggle } from '@/components/ui/Toggle'
import {
  fetchBackupImportStatus,
  fetchBackupStatus,
  fetchDataOverview,
  importBackupFile,
  resetCrawlData,
  resetResourceData,
  runBackupNow,
  saveBackupConfig,
} from '@/lib/api/system'
import type { BackupImportJob, BackupStatus, DataOverviewResponse } from '@/lib/api/types'
import {
  listExportRuns,
  publishExportRun,
  runExport,
  type ExportRun,
} from '@/lib/api/exportApi'
import { cn } from '@/lib/utils'
import { formatTime } from '@/features/resources/format'

function formatBytes(n: number | undefined): string {
  const v = Number(n || 0)
  if (v < 1024) return `${v} B`
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`
  if (v < 1024 ** 3) return `${(v / (1024 * 1024)).toFixed(2)} MB`
  return `${(v / 1024 ** 3).toFixed(2)} GB`
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="card flex flex-col items-center justify-center gap-1 py-3">
      <span className="text-[20px] font-semibold leading-none tabular-nums text-[var(--ink)]">{value}</span>
      <span className="text-[12px] text-[var(--mute)]">{label}</span>
    </div>
  )
}

export function DataOverviewSection() {
  const { toast } = useOverlay()
  const [overview, setOverview] = useState<DataOverviewResponse | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      setOverview(await fetchDataOverview())
    } catch (e) {
      toast(e instanceof Error ? e.message : '读取数据概览失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    // 读取数据概览属于 effect 的正当用途
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  if (loading && !overview) {
    return <div className="py-10 text-center text-[13px] text-[var(--mute)]">加载中…</div>
  }
  const ov = overview?.overview
  return (
    <div className="flex flex-col gap-5 pb-8 pt-2">
      <div>
        <div className="ios-group-title">当前数据量</div>
        <div className="grid grid-cols-3 gap-2">
          <Stat label="资源数" value={ov?.resources ?? 0} />
          <Stat label="链接数" value={ov?.links ?? 0} />
          <Stat label="来源数" value={ov?.sources ?? 0} />
          <Stat label="来源记录" value={ov?.resource_sources ?? 0} />
          <Stat label="导出任务" value={ov?.import_jobs ?? 0} />
          <Stat label="活动日志" value={ov?.activity_logs ?? 0} />
        </div>
      </div>
      <div>
        <div className="ios-group-title">资源数据库</div>
        <div className="ios-group">
          <div className="px-4 py-3 text-[13px] leading-relaxed text-[var(--mute)]">
            资源库固定使用 SHTDB 内置 PostgreSQL（shtdb），不支持切换外部数据库。
          </div>
        </div>
      </div>
    </div>
  )
}

export function ExportSection() {
  const { toast } = useOverlay()
  const [exportRuns, setExportRuns] = useState<ExportRun[]>([])
  const [exporting, setExporting] = useState<'full' | 'recent30d' | null>(null)
  const [publishingId, setPublishingId] = useState<number | null>(null)
  const [publishAfterExport, setPublishAfterExport] = useState(false)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const out = await listExportRuns()
      setExportRuns(out.runs)
    } catch (e) {
      toast(e instanceof Error ? e.message : '读取导出记录失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    // 读取导出记录属于 effect 的正当用途
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  async function doExport(mode: 'full' | 'recent30d'): Promise<void> {
    if (exporting) return
    setExporting(mode)
    try {
      const out = await runExport({ scope: 'sehuatang', mode, publish: publishAfterExport })
      toast(out.message, 'success')
      await load()
    } catch (e) {
      toast(e instanceof Error ? e.message : '导出失败', 'error')
    } finally {
      setExporting(null)
    }
  }

  async function doPublish(run: ExportRun): Promise<void> {
    if (publishingId != null) return
    setPublishingId(run.id)
    try {
      const out = await publishExportRun(run.id)
      toast(out.message, 'success')
      await load()
    } catch (e) {
      toast(e instanceof Error ? e.message : '发布失败', 'error')
    } finally {
      setPublishingId(null)
    }
  }

  if (loading) {
    return <div className="py-10 text-center text-[13px] text-[var(--mute)]">加载中…</div>
  }

  return (
    <div className="flex flex-col gap-5 pb-8 pt-2">
      <div>
        <div className="ios-group-title">资源包导出</div>
        <div className="ios-group">
          <div className="flex min-h-[52px] items-center gap-3 px-4">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] text-[var(--ink)]">导出后发布到 GitHub Release</p>
              <p className="text-[11px] text-[var(--mute)]">
                目标仓库由后端 GITHUB_REPO 配置（默认 poillysky/SHTDB）
              </p>
            </div>
            <Toggle
              checked={publishAfterExport}
              label="导出后发布到 GitHub Release"
              onChange={setPublishAfterExport}
            />
          </div>
          <div className="flex gap-2 px-4 py-3 shadow-[inset_0_0.5px_0_0_var(--hairline)]">
            <button
              type="button"
              disabled={exporting != null}
              onClick={() => void doExport('full')}
              className="h-10 flex-1 rounded-[10px] bg-[var(--brand)] text-[14px] font-medium text-white disabled:opacity-50"
            >
              {exporting === 'full' ? '导出中…' : '导出全量包'}
            </button>
            <button
              type="button"
              disabled={exporting != null}
              onClick={() => void doExport('recent30d')}
              className="h-10 flex-1 rounded-[10px] bg-[var(--ios-fill)] text-[14px] font-medium text-[var(--ink)] disabled:opacity-50"
            >
              {exporting === 'recent30d' ? '导出中…' : '导出 30 天包'}
            </button>
          </div>
          {exportRuns.length > 0 ? (
            <div className="shadow-[inset_0_0.5px_0_0_var(--hairline)]">
              {exportRuns.slice(0, 5).map((run, i) => (
                <div
                  key={run.id}
                  className={cn(
                    'flex items-center gap-2 px-4 py-2.5',
                    i > 0 && 'shadow-[inset_0_0.5px_0_0_var(--hairline)]',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] text-[var(--ink)]">{run.base_name}</p>
                    <p className="truncate text-[11px] text-[var(--mute)]">
                      {run.row_count} 条 · {run.status}
                      {run.release_url ? ' · 已发布' : ''}
                      {run.error ? ` · ${run.error}` : ''}
                    </p>
                  </div>
                  {run.status === 'done' && !run.release_url ? (
                    <button
                      type="button"
                      disabled={publishingId != null}
                      onClick={() => void doPublish(run)}
                      className="shrink-0 rounded-full bg-[var(--ios-fill)] px-2.5 py-1 text-[11px] text-[var(--brand)] disabled:opacity-40"
                    >
                      {publishingId === run.id ? '发布中…' : '发布'}
                    </button>
                  ) : run.release_url ? (
                    <a
                      href={run.release_url}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 text-[11px] text-[var(--brand)]"
                    >
                      查看
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export function BackupSection() {
  const { toast } = useOverlay()
  const [backup, setBackup] = useState<BackupStatus | null>(null)
  const [backupEnabled, setBackupEnabled] = useState(false)
  const [hour, setHour] = useState(3)
  const [minute, setMinute] = useState(0)
  const [loading, setLoading] = useState(true)
  const [savingBackup, setSavingBackup] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)

  const load = useCallback(async () => {
    try {
      const bk = await fetchBackupStatus()
      setBackup(bk)
      setBackupEnabled(bk.enabled)
      setHour(bk.hour ?? 3)
      setMinute(bk.minute ?? 0)
    } catch (e) {
      toast(e instanceof Error ? e.message : '读取备份状态失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    // 读取备份状态属于 effect 的正当用途
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  async function saveBackup(): Promise<void> {
    if (savingBackup) return
    setSavingBackup(true)
    try {
      const out = await saveBackupConfig({ enabled: backupEnabled, hour, minute })
      setBackup(out)
      toast('备份配置已保存', 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存失败', 'error')
    } finally {
      setSavingBackup(false)
    }
  }

  async function runBackup(): Promise<void> {
    setBusy('backup')
    setConfirm(false)
    try {
      const out = await runBackupNow()
      await load()
      toast(
        out.ok ? `备份成功 · ${formatBytes(out.bytes)}` : out.error || '备份失败',
        out.ok ? 'success' : 'error',
      )
    } catch (e) {
      toast(e instanceof Error ? e.message : '备份失败', 'error')
      await load()
    } finally {
      setBusy(null)
    }
  }

  if (loading) {
    return <div className="py-10 text-center text-[13px] text-[var(--mute)]">加载中…</div>
  }

  return (
    <div className="flex flex-col gap-5 pb-8 pt-2">
      <div>
        <div className="ios-group-title">资源库备份</div>
        <div className="ios-group">
          <div className="flex min-h-[52px] items-center gap-3 px-4">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] text-[var(--ink)]">每日自动备份</p>
              <p className="text-[11px] text-[var(--mute)]">
                {backup?.last_at
                  ? `上次：${formatTime(backup.last_at)} · ${backup.last_ok ? '成功' : backup.last_error || '失败'}`
                  : '尚未执行过备份'}
              </p>
            </div>
            <Toggle checked={backupEnabled} label="每日自动备份" onChange={setBackupEnabled} />
          </div>
          <div className="flex items-center gap-3 px-4 py-3 shadow-[inset_0_0.5px_0_0_var(--hairline)]">
            <span className="text-[14px] text-[var(--ink)]">执行时间</span>
            <span className="flex-1" />
            <input
              type="number"
              min={0}
              max={23}
              value={hour}
              onChange={(e) => setHour(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
              className="w-[56px] rounded-[8px] bg-[var(--ios-fill)] px-2 py-1.5 text-center text-[14px] tabular-nums text-[var(--ink)] outline-none"
            />
            <span className="text-[13px] text-[var(--mute)]">时</span>
            <input
              type="number"
              min={0}
              max={59}
              value={minute}
              onChange={(e) => setMinute(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
              className="w-[56px] rounded-[8px] bg-[var(--ios-fill)] px-2 py-1.5 text-center text-[14px] tabular-nums text-[var(--ink)] outline-none"
            />
            <span className="text-[13px] text-[var(--mute)]">分</span>
          </div>
          <div className="flex gap-2 px-4 py-3 shadow-[inset_0_0.5px_0_0_var(--hairline)]">
            <button
              type="button"
              disabled={savingBackup}
              onClick={() => void saveBackup()}
              className="h-10 flex-1 rounded-[10px] bg-[var(--ios-fill)] text-[14px] font-medium text-[var(--ink)] disabled:opacity-50"
            >
              {savingBackup ? '保存中…' : '保存配置'}
            </button>
            <button
              type="button"
              disabled={!!busy || backup?.busy}
              onClick={() => setConfirm(true)}
              className="h-10 flex-1 rounded-[10px] bg-[var(--brand)] text-[14px] font-medium text-white disabled:opacity-50"
            >
              {busy === 'backup' ? '备份中…' : '立即备份'}
            </button>
          </div>
          {backup?.file?.exists ? (
            <div className="px-4 py-3 text-[12px] text-[var(--mute)] shadow-[inset_0_0.5px_0_0_var(--hairline)]">
              备份文件：{backup.file.filename || backup.file.path} · {formatBytes(backup.file.bytes)}
            </div>
          ) : null}
        </div>
        <p className="px-1 pt-2 text-[11px] leading-relaxed text-[var(--mute)]">
          备份格式为 JSON + gzip，包含资源、链接与来源记录，不依赖 pg_dump。
        </p>
      </div>

      <AppCenterModal
        open={confirm}
        title="立即备份资源库"
        onClose={() => setConfirm(false)}
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirm(false)}
              className="h-11 flex-1 rounded-[10px] bg-[var(--ios-fill)] text-[16px] font-medium text-[var(--ink)]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void runBackup()}
              className="h-11 flex-1 rounded-[10px] bg-[var(--brand)] text-[16px] font-semibold text-white"
            >
              确认
            </button>
          </div>
        }
      >
        <p className="text-[14px] leading-relaxed text-[var(--mute)]">
          将覆盖磁盘上的同一份资源备份文件。确定继续？
        </p>
      </AppCenterModal>
    </div>
  )
}

export function DataResetSection() {
  const { toast } = useOverlay()
  const [busy, setBusy] = useState<string | null>(null)
  const [importJob, setImportJob] = useState<BackupImportJob | null>(null)
  const [uploadPct, setUploadPct] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [confirm, setConfirm] = useState<'import' | null>(null)
  const [confirmCrawl, setConfirmCrawl] = useState('')
  const [confirmResources, setConfirmResources] = useState('')

  const load = useCallback(async () => {
    try {
      const bk = await fetchBackupStatus()
      if (bk.import_job) setImportJob(bk.import_job)
    } catch {
      // 忽略初始状态读取失败
    }
  }, [])

  useEffect(() => {
    // 读取导入任务初始状态属于 effect 的正当用途
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  useEffect(() => {
    if (!importJob?.active) return
    const timer = window.setInterval(() => {
      void fetchBackupImportStatus()
        .then((st) => setImportJob(st.import_job))
        .catch(() => undefined)
    }, 2000)
    return () => window.clearInterval(timer)
  }, [importJob?.active])

  async function startImport(): Promise<void> {
    if (!importFile) {
      toast('请先选择备份文件', 'warn')
      return
    }
    setConfirm(null)
    setBusy('import')
    setUploadPct(1)
    setImportJob({
      active: true,
      phase: 'upload',
      percent: 1,
      message: '正在上传备份…',
      filename: importFile.name,
    })
    try {
      const out = await importBackupFile(importFile, { onProgress: setUploadPct })
      if (out.import_job) setImportJob(out.import_job)
      toast(out.message || '导入已开始', 'success')
    } catch (e) {
      setImportJob(null)
      toast(e instanceof Error ? e.message : '导入失败', 'error')
    } finally {
      setBusy(null)
      setImportFile(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function resetCrawl(e: FormEvent): Promise<void> {
    e.preventDefault()
    if (confirmCrawl !== '清空爬取') return
    setBusy('reset-crawl')
    try {
      const out = await resetCrawlData(confirmCrawl)
      setConfirmCrawl('')
      toast(out.message || '已清空爬取记录', 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : '清空失败', 'error')
    } finally {
      setBusy(null)
    }
  }

  async function resetResources(e: FormEvent): Promise<void> {
    e.preventDefault()
    if (confirmResources !== '清空资源') return
    setBusy('reset-resources')
    try {
      const out = await resetResourceData(confirmResources)
      setConfirmResources('')
      toast(out.message || '已清空资源库', 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : '清空失败', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-5 pb-8 pt-2">
      <div>
        <div className="ios-group-title">导入备份</div>
        <div className="ios-group">
          <div className="flex flex-col gap-2 px-4 py-3">
            <p className="text-[12px] leading-relaxed text-[var(--mute)]">
              从备份文件恢复资源库：会替换当前资源、链接与来源记录，账号与设置不受影响。支持 SHTDB 导出的 .json.gz 备份。
            </p>
            <input
              ref={fileRef}
              type="file"
              accept=".json,.gz,.json.gz"
              disabled={!!busy || !!importJob?.active}
              onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
              className="w-full text-[13px] text-[var(--ink)] file:mr-3 file:rounded-full file:border-0 file:bg-[var(--ios-fill)] file:px-3 file:py-1.5 file:text-[13px] file:text-[var(--ink)]"
            />
            {importJob ? (
              <div className="rounded-[10px] bg-[var(--ios-fill)] px-3 py-2.5">
                <div className="flex items-center justify-between text-[12px] text-[var(--ink)]">
                  <span className="min-w-0 flex-1 truncate">
                    {importJob.filename ? `${importJob.filename} · ` : ''}
                    {importJob.message || importJob.phase}
                  </span>
                  <span className="ml-2 shrink-0 tabular-nums text-[var(--mute)]">
                    {importJob.phase === 'upload' ? `${uploadPct}%` : `${importJob.percent ?? 0}%`}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--ios-cell)]">
                  <div
                    className={cn('h-full', importJob.error ? 'bg-red-500' : 'bg-[var(--brand)]')}
                    style={{
                      width: `${Math.min(100, importJob.phase === 'upload' ? uploadPct : importJob.percent ?? 0)}%`,
                    }}
                  />
                </div>
              </div>
            ) : null}
          </div>
          <div className="px-4 pb-3">
            <button
              type="button"
              disabled={!importFile || !!busy || !!importJob?.active}
              onClick={() => setConfirm('import')}
              className="h-10 w-full rounded-[10px] bg-[var(--ios-fill)] text-[14px] font-medium text-[var(--ink)] disabled:opacity-40"
            >
              {busy === 'import' ? '上传中…' : '导入所选备份'}
            </button>
          </div>
        </div>
      </div>

      <div>
        <div className="ios-group-title">清空数据</div>
        <div className="ios-group">
          <form onSubmit={(e) => void resetCrawl(e)} className="flex flex-col gap-2 px-4 py-3">
            <p className="text-[14px] font-medium text-[var(--ink)]">清空爬取记录</p>
            <p className="text-[12px] leading-relaxed text-[var(--mute)]">
              只清爬虫队列、游标与活动日志，资源库保留。执行前请先关闭爬虫。
            </p>
            <div className="flex gap-2">
              <input
                value={confirmCrawl}
                onChange={(e) => setConfirmCrawl(e.target.value)}
                placeholder="输入「清空爬取」确认"
                className="min-w-0 flex-1 rounded-[8px] bg-[var(--ios-fill)] px-2.5 py-2 text-[13px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]"
              />
              <button
                type="submit"
                disabled={confirmCrawl !== '清空爬取' || !!busy}
                className="shrink-0 rounded-[8px] bg-red-500 px-3 py-2 text-[13px] font-medium text-white disabled:opacity-40"
              >
                {busy === 'reset-crawl' ? '清空中…' : '清空'}
              </button>
            </div>
          </form>
          <form
            onSubmit={(e) => void resetResources(e)}
            className="flex flex-col gap-2 px-4 py-3 shadow-[inset_0_0.5px_0_0_var(--hairline)]"
          >
            <p className="text-[14px] font-medium text-[var(--ink)]">清空资源库</p>
            <p className="text-[12px] leading-relaxed text-[var(--mute)]">
              只清已入库资源、链接与来源记录，账号与设置保留。
            </p>
            <div className="flex gap-2">
              <input
                value={confirmResources}
                onChange={(e) => setConfirmResources(e.target.value)}
                placeholder="输入「清空资源」确认"
                className="min-w-0 flex-1 rounded-[8px] bg-[var(--ios-fill)] px-2.5 py-2 text-[13px] text-[var(--ink)] outline-none placeholder:text-[var(--placeholder)]"
              />
              <button
                type="submit"
                disabled={confirmResources !== '清空资源' || !!busy}
                className="shrink-0 rounded-[8px] bg-red-500 px-3 py-2 text-[13px] font-medium text-white disabled:opacity-40"
              >
                {busy === 'reset-resources' ? '清空中…' : '清空'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <AppCenterModal
        open={confirm !== null}
        title="导入备份"
        onClose={() => setConfirm(null)}
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirm(null)}
              className="h-11 flex-1 rounded-[10px] bg-[var(--ios-fill)] text-[16px] font-medium text-[var(--ink)]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void startImport()}
              className="h-11 flex-1 rounded-[10px] bg-[var(--brand)] text-[16px] font-semibold text-white"
            >
              确认
            </button>
          </div>
        }
      >
        <p className="text-[14px] leading-relaxed text-[var(--mute)]">
          将用备份文件替换当前资源库内容，确定继续？
        </p>
      </AppCenterModal>
    </div>
  )
}
