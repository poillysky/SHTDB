// SHTDB 后端契约类型。
//
// 字段名、枚举值照抄后端序列化结果；改契约先改这里。
// 按领域分段：认证 / 系统 / 资源 / 论坛 / 爬虫 / 导入 / 数据与备份 / 用户。

export interface ApiErrorBody {
  error: {
    code: string
    message: string
    detail?: unknown
  }
}

// ------------------------------------------------------------------ 认证

export interface AuthStatus {
  enabled: boolean
  needs_setup: boolean
  has_password: boolean
  session_count: number
  username: string | null
}

// ------------------------------------------------------------------ 系统

export interface InfoResponse {
  name: string
  version: string
  api_version: string
  build: string
  os: string
  arch: string
  uptime_ms: number
  auth_enabled: boolean
  config_version: number
  database?: string
  export_format?: string
  github_repo?: string
}

/** `GET /api/system`：资源库运维快照。 */
export interface SystemView {
  resources_total: number
  sources_total: number
  tasks_running: number
  uptime_sec: number
}

export interface SiteSettings {
  web_crawler_proxy: string
  search_frontend_url: string
  flaresolverr_url: string
  crawl_interval_label?: string
}

export interface DataOverview {
  resources: number
  resource_sources: number
  import_jobs: number
  crawl_pages: number
  crawl_pending: number
  crawl_boards: number
  activity_logs: number
  sources?: number
  boards?: number
  links?: number
}

export interface DataOverviewResponse {
  overview: DataOverview
  crawler_running: boolean
  crawler_enabled: boolean
}

export interface ResetResult {
  message: string
  [key: string]: unknown
}

// ------------------------------------------------------------------ 资源

export type LinkKind = 'magnet' | 'ed2k' | '115share' | 'stub' | 'failed'

export type ResultFilter = 'all' | LinkKind | 'multi'

export interface ResourceAsset {
  hash: string
  filename: string | null
  size: number
  ed2k_link: string | null
  preview_images: string[]
  link_kind: LinkKind
}

export interface ResourceItem {
  id: number
  hash: string
  hashes: string[]
  filename: string
  size: number
  title: string | null
  description: string | null
  source_url: string | null
  forum_id: string | null
  forum_name: string | null
  board_fid: string | null
  board_name: string | null
  source_key: string
  source_type: string
  link_kind: LinkKind
  import_outcome: string | null
  ed2k_link: string | null
  ed2k_links: string[]
  extract_password: string | null
  preview_images: string[]
  tags: string[]
  asset_count: number
  assets: ResourceAsset[]
  created_at: string | null
  updated_at: string | null
}

export interface ResourceFacets {
  sources: Record<string, number>
  boards: Array<{ name: string; count: number }>
  forums?: Array<{ id: string; name: string; count: number }>
  results?: Record<string, number>
}

export interface ResourceList {
  items: ResourceItem[]
  count: number
  total: number | null
  page: number
  page_size: number
  pages: number | null
  boards: string[] | null
  facets: ResourceFacets | null
}

export interface ResourceQuery {
  page?: number
  page_size?: number
  source?: string
  board?: string
  result?: string
  forum?: string
  q?: string
  include_facets?: boolean
  include_total?: boolean
  include_items?: boolean
}

export interface ResourceSelectionItem {
  id: number
  hash: string
  hashes: string[]
  source_url: string | null
  title: string | null
  link_kind: LinkKind
  asset_count: number
}

export interface ResourceIdsResult {
  items: ResourceSelectionItem[]
  count: number
  total: number
  limit: number
  truncated: boolean
  ids: number[]
  hashes: string[]
}

export interface RecrawlItemResult {
  ok: boolean
  imported?: boolean
  removed?: boolean
  queued?: boolean
  hash?: string
  tid?: number
  url?: string
  title?: string
  verdict?: string
  verdict_label?: string
  outcome?: string
  note?: string
  error?: string
}

export interface RecrawlBatchResult {
  ok: boolean
  mode?: 'immediate' | 'queued' | 'background' | 'failed'
  started?: number
  imported?: number
  removed?: number
  queued?: number
  failed?: number
  note?: string
  error?: string
  items?: RecrawlItemResult[]
}

// ------------------------------------------------------------------ 论坛

export interface ForumBoard {
  /** 爬取单位 key，如 95:716；无分类板为纯 fid */
  key?: string
  fid: string
  typeid?: string
  name: string
  board_name?: string
  type_name?: string
  primary_link: string
  enabled?: boolean
  category?: string
  hot?: boolean
  priority?: number
}

export interface ForumCrawlerConfig {
  web_crawler_enabled: boolean
  web_crawl_urls: string
  preferred_entry_url?: string
  web_crawler_interval_minutes: number
  web_crawler_timeout: number
  web_crawler_ua: string
  web_crawler_cookie: string
  web_crawler_account_cookie?: string
  web_crawler_account_stub_daily_limit?: number
  web_crawler_auto_discover: boolean
  web_crawler_max_boards_per_run: number
  web_crawler_list_pages_per_board: number
  web_crawler_manual_head_pages?: number
  board_manual_head_pages?: Record<string, number>
  web_crawler_list_known_stop_pages?: number
  web_crawler_board_refresh_hours: number
  web_crawler_max_threads_per_run: number
  web_crawler_request_delay: number
  web_crawler_fetch_failure_threshold: number
  web_crawler_fetch_cooldown_seconds: number
  web_crawler_fetch_max_cooldowns: number
  web_crawler_autothrottle_max_delay: number
  web_crawler_autothrottle_window: number
  web_crawler_target_imports: number
  web_crawler_require_structured_desc: boolean
  web_crawler_one_link_per_thread: boolean
  web_crawler_max_list_pages: number
  web_crawler_fetch_retries: number
  web_crawler_thread_timeout: number
  web_crawler_random_tid_min?: number
  web_crawler_random_tid_max?: number
  web_crawler_random_tid_probe?: number
  web_crawler_random_tid_import_target?: number
  enabled_board_fids?: string[]
  active_board_fid: string
  board_list_cursors?: Record<string, number>
  board_order: string[]
}

export interface ForumFormatGuide {
  id: string
  title: string
  primary_link: string
  fids?: string[]
  summary: string
  fields: string[]
  notes: string[]
}

export interface ForumCapabilities {
  registered?: boolean
  configurable?: boolean
  crawlable?: boolean
  boards_ready?: boolean
  parsers_ready?: boolean
}

export interface ForumItem {
  id: string
  name: string
  base_url: string
  icon_url?: string | null
  status: 'active' | 'planned' | string
  site_dedicated?: boolean
  crawler_registered?: boolean
  crawler_module?: string | null
  capabilities?: ForumCapabilities
  board_count?: number
  unit_count?: number
  boards: ForumBoard[]
  crawler_config: ForumCrawlerConfig | null
  policies?: string[]
  structure_labels?: string[]
  format_guides?: ForumFormatGuide[]
}

export interface ForumRulesResponse {
  active_forum_id: string
  focus_forum_id?: string
  site_crawler_forum_id?: string
  registered_crawler_forums?: string[]
  crawlable_forum_ids?: string[]
  enabled_crawler_forum_ids?: string[]
  scheduling_model?: string
  scheduling_note?: string
  forums: ForumItem[]
  forum_configs: Record<string, ForumCrawlerConfig>
}

export interface ForumLinkTestResult {
  forum_id: string
  ok: boolean
  message: string
  status_code: number | null
  elapsed_ms: number | null
  test_url: string
  proxy?: string
  proxy_used?: boolean
  final_url?: string | null
  tried?: string[]
  preferred_used?: boolean
}

export interface ParseThreadBody {
  url: string
  fid?: string
  proxy?: string
}

export interface ParseThreadResult {
  message?: string
  forum_id?: string
  title?: string
  tid?: number
  import_verdict?: string
  import_outcome?: string
  final_ed2k_count?: number
  final_magnet_count?: number
  description?: string | null
  preview_images?: string[]
  ed2k_links?: string[]
  magnet_links?: string[]
  extract_password?: string | null
  board_fid?: string | null
  board_name?: string | null
  mobile_input?: boolean
  url_converted?: boolean
  warnings?: string[]
  [key: string]: unknown
}

// ------------------------------------------------------------------ 爬虫

export interface CrawlerActivity {
  id?: number
  t: string
  msg: string
  level?: string
  message?: string
}

export interface CrawlerBoardProgress {
  fid: string
  name: string
  pending: string | number
  done: string | number
}

export interface CrawlerRandomProgress {
  active?: boolean
  probe_budget?: number
  probed?: number
  imported?: number
  stubbed?: number
  missing?: number
  skipped_dup?: number
  failed?: number
  skipped?: number
  session_probed?: number
  persist_probed?: number
  adaptive?: boolean
  samples?: Array<{
    tid?: number
    status?: string
    verdict?: string
    title?: string
    fid?: number | null
    error?: string
  }>
}

export interface CrawlerStubProgress {
  active?: boolean
  remaining?: number
  budget?: number
  done?: number
  upgraded?: number
  still_stub?: number
  failed?: number
  skipped_prep?: number
  current_tid?: number | null
  current_title?: string
}

export interface CrawlerMetrics {
  discovered?: number
  enqueued?: number
  crawled?: number
  imports?: number
  stubs?: number
  retries?: number
  queue_ready?: number
  queue_abnormal?: number
  queue_soft_ad?: number
  queue_deferred?: number
  discarded_failed?: number
  discarded_skipped?: number
  discarded_total?: number
  random_probed?: number
  random_budget?: number
  random_imported?: number
  random_session?: number
  stub_done?: number
  stub_budget?: number
  stub_remaining?: number
  stub_upgraded?: number
  priority_stubs?: number
  frame_fail_total?: number
  account_stub_daily_limit?: number
  account_stub_daily_used?: number
  account_stub_daily_remaining?: number | null
  board_updated?: number
  imports_per_minute?: number
}

export interface CrawlerStatus {
  forum_id: string
  active_forum_id: string
  focus_forum_id?: string
  active_forum_name?: string
  running_forum_id?: string | null
  enabled_crawler_forum_ids?: string[]
  enabled: boolean
  active_board_fid: string
  enabled_board_fids?: string[]
  request_delay?: number
  list_pages_per_board?: number
  interval_minutes: number
  interval_label: string
  running: boolean
  looping?: boolean
  loop_kind?: string | null
  stopping?: boolean
  phase: string
  last_started_at?: string | null
  last_finished_at?: string | null
  last_result?: Record<string, unknown> | null
  random_progress?: CrawlerRandomProgress
  account_stub_progress?: CrawlerStubProgress
  board_list_cursors?: Record<string, number>
  web_crawl_urls?: string
  preferred_entry_url?: string
  thread_root?: string
  activity: CrawlerActivity[]
  boards: CrawlerBoardProgress[]
  queue?: {
    ready?: number
    soft_ad?: number
    abnormal?: number
    deferred?: number
    total_pending?: number
  }
  discarded?: { failed?: number; skipped?: number; total?: number }
  throttle?: { fetch_delay_current?: number; fetch_success_rate?: number | null }
  metrics: CrawlerMetrics
  import_rate?: { per_minute?: number; window_sec?: number; raw_count?: number }
  latest_activity_id?: number
}

export type QueueBrowseKind = 'ready' | 'abnormal' | 'discarded' | 'stubs' | 'frame_fail'

export interface QueueBrowseItem {
  url?: string
  tid?: number | null
  thread_title?: string | null
  board_fid?: string | null
  board_name?: string | null
  forum_id?: string | null
  status?: string
  outcome?: string | null
  last_error?: string | null
  fetch_fail_count?: number | null
  crawled_at?: string | null
  created_at?: string | null
  updated_at?: string | null
  hash?: string | null
  source_url?: string | null
  title?: string | null
  import_outcome?: string | null
  ed2k_link?: string | null
  retry_after?: string | null
  resource_kind?: string | null
  reason_kind?: string | null
}

export interface QueueBrowseResult {
  kind: QueueBrowseKind | string
  status?: string
  q: string
  reason?: string
  limit: number
  offset: number
  total: number
  counts?: {
    failed?: number
    skipped?: number
    total?: number
    structure?: number
    capacity?: number
    name?: number
    link?: number
    preview?: number
    review?: number
    reviewed?: number
  }
  kind_counts?: Record<string, number>
  reasons?: Array<{ reason: string; count: number }>
  items: QueueBrowseItem[]
}

export interface QueueActionResult {
  message: string
  kind?: string
  label?: string
  matched?: number
  requeued?: number
  selected?: number
  crawled?: number
  imports?: number
  stubs?: number
  skipped?: number
  failed?: number
  note?: string
  updated?: number
  [key: string]: unknown
}

// ------------------------------------------------------------------ 导入

export interface ImportFromUrlPayload {
  url: string
  forum_id: string
  board_fid?: string
}

export interface ImportFromUrlResult {
  message: string
  count: number
  forum_id: string
  title?: string
  link_kind?: LinkKind
  stub?: boolean
  hash?: string | null
  import_outcome?: string
  board_fid?: string
  board_name?: string
  source_url?: string
  magnets?: number
  ed2k?: number
}

// ------------------------------------------------------------------ 备份

export interface BackupFileInfo {
  exists: boolean
  path?: string
  filename?: string
  bytes: number
  mtime?: string | null
}

export interface BackupImportJob {
  active: boolean
  phase: string
  percent: number
  message: string
  filename?: string
  processed?: number
  total?: number
  ok?: boolean | null
  error?: string | null
  stats?: {
    resources_inserted?: number
    resources_updated?: number
    resources_skipped?: number
    tags_upserted?: number
    resource_tags_linked?: number
  } | null
  started_at?: string | null
  finished_at?: string | null
}

export interface BackupStatus {
  message?: string
  enabled: boolean
  hour: number
  minute: number
  last_ok?: boolean
  last_at?: string | null
  last_error?: string | null
  last_bytes?: number
  last_run_date?: string | null
  file: BackupFileInfo
  busy?: boolean
  import_job?: BackupImportJob
}

export interface BackupImportStartResult {
  message: string
  started?: boolean
  ok: boolean
  filename?: string
  bytes?: number
  busy?: boolean
  import_job?: BackupImportJob
  error?: string
}

export interface BackupImportStatus {
  message?: string
  busy: boolean
  import_job: BackupImportJob
}

// ------------------------------------------------------------------ 用户

export interface AuthRole {
  name: string
  label: string
  permissions: string[]
}

export interface ManagedUser {
  id: number
  username: string
  display_name: string | null
  is_active: boolean
  roles: string[]
  created_at: string | null
  last_login_at: string | null
}

export interface UsersResponse {
  users: ManagedUser[]
  roles: AuthRole[]
}

// ------------------------------------------------------------------ 日志

export type EventLevel = 'debug' | 'info' | 'warn' | 'error'

export interface LogEvent {
  seq: number
  at_ms: number
  level: EventLevel
  category: string
  message_key: string | null
  message: string | null
  detail: Record<string, string>
}

export interface EventHistory {
  events: LogEvent[]
  last_seq: number
  backlog: number
}
