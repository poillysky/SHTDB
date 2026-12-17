//! 站点设置、数据概览、资源库备份/恢复与清空。
//! 参数与旧色花堂项目对齐，但备份格式改为 JSON + gzip（不依赖 pg_dump，流式读写更可控）。

use std::fs::File;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

use axum::extract::{Multipart, State};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::{Timelike, Utc};
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{PgPool, Postgres, Transaction};

use crate::auth::extractor::AuthUser;
use crate::error::AppError;
use crate::state::AppState;

const KEY_PROXY: &str = "web_crawler_proxy";
const KEY_SEARCH_FRONT: &str = "search_frontend_url";
const KEY_FLARE: &str = "flaresolverr_url";

const KEY_BACKUP_ENABLED: &str = "backup_enabled";
const KEY_BACKUP_HOUR: &str = "backup_hour";
const KEY_BACKUP_MINUTE: &str = "backup_minute";
const KEY_LAST_OK: &str = "backup_last_ok";
const KEY_LAST_AT: &str = "backup_last_at";
const KEY_LAST_ERROR: &str = "backup_last_error";
const KEY_LAST_BYTES: &str = "backup_last_bytes";
const KEY_LAST_RUN_DATE: &str = "backup_last_run_date";

const BACKUP_FILENAME: &str = "shtdb-resources.json.gz";
const BACKUP_FORMAT: &str = "shtdb-resources-v1";
const BACKUP_TABLES: [&str; 4] = ["article", "article_links", "article_sources", "sources"];
const DEFAULT_SEARCH_FRONT: &str = "http://localhost:3010";

static BACKUP_BUSY: AtomicBool = AtomicBool::new(false);
static IMPORT_JOB: OnceLock<Mutex<ImportJob>> = OnceLock::new();

#[derive(Debug, Clone, serde::Serialize)]
struct ImportJob {
    active: bool,
    phase: String,
    percent: i64,
    message: String,
    filename: Option<String>,
    processed: Option<i64>,
    total: Option<i64>,
    ok: Option<bool>,
    error: Option<String>,
    stats: Option<Value>,
    started_at: Option<String>,
    finished_at: Option<String>,
}

impl Default for ImportJob {
    fn default() -> Self {
        Self {
            active: false,
            phase: "idle".to_string(),
            percent: 0,
            message: String::new(),
            filename: None,
            processed: None,
            total: None,
            ok: None,
            error: None,
            stats: None,
            started_at: None,
            finished_at: None,
        }
    }
}

fn import_job() -> &'static Mutex<ImportJob> {
    IMPORT_JOB.get_or_init(|| Mutex::new(ImportJob::default()))
}

fn job_snapshot() -> ImportJob {
    import_job().lock().map(|g| g.clone()).unwrap_or_default()
}

fn set_job(job: ImportJob) {
    if let Ok(mut g) = import_job().lock() {
        *g = job;
    }
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/settings", get(get_settings).put(put_settings))
        .route("/api/system/data-overview", get(data_overview))
        .route("/api/system/backup", get(get_backup).put(put_backup))
        .route("/api/system/backup/run", post(run_backup_handler))
        .route("/api/system/backup/import/status", get(import_status))
        .route("/api/system/backup/import", post(import_backup))
        .route("/api/system/reset-crawl", post(reset_crawl))
        .route("/api/system/reset-resources", post(reset_resources))
}

async fn get_setting(pool: &PgPool, key: &str, default: &str) -> Result<String, AppError> {
    let row: Option<String> = sqlx::query_scalar("SELECT value FROM collector_settings WHERE key = $1")
        .bind(key)
        .fetch_optional(pool)
        .await?;
    Ok(row.unwrap_or_else(|| default.to_string()))
}

async fn save_settings(pool: &PgPool, pairs: &[(&str, String)]) -> Result<(), AppError> {
    for (key, value) in pairs {
        sqlx::query(
            "INSERT INTO collector_settings (key, value, updated_at) VALUES ($1, $2, now()) \
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()",
        )
        .bind(key)
        .bind(value)
        .execute(pool)
        .await?;
    }
    Ok(())
}

fn normalize_flaresolverr_url(raw: &str) -> String {
    let s = raw.trim().trim_end_matches('/');
    if s.is_empty() {
        return String::new();
    }
    if s.ends_with("/v1") {
        s.to_string()
    } else {
        format!("{s}/v1")
    }
}

fn normalize_search_front(raw: &str) -> String {
    let s = raw.trim().trim_end_matches('/');
    if s.is_empty() {
        DEFAULT_SEARCH_FRONT.to_string()
    } else {
        s.to_string()
    }
}

async fn site_settings_json(pool: &PgPool) -> Result<Value, AppError> {
    let proxy = get_setting(pool, KEY_PROXY, "").await?;
    let search = get_setting(pool, KEY_SEARCH_FRONT, DEFAULT_SEARCH_FRONT).await?;
    let flare = normalize_flaresolverr_url(&get_setting(pool, KEY_FLARE, "").await?);
    Ok(json!({
        "web_crawler_proxy": proxy,
        "search_frontend_url": search,
        "flaresolverr_url": flare,
        "web_crawler_interval_minutes": 0,
        "crawl_interval_label": "连续无间隔",
    }))
}

async fn get_settings(State(state): State<AppState>, _user: AuthUser) -> Result<Json<Value>, AppError> {
    Ok(Json(site_settings_json(&state.pool).await?))
}

#[derive(Debug, Deserialize)]
struct SiteSettingsBody {
    #[serde(default)]
    web_crawler_proxy: String,
    #[serde(default)]
    search_frontend_url: String,
    #[serde(default)]
    flaresolverr_url: String,
}

async fn put_settings(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<SiteSettingsBody>,
) -> Result<Json<Value>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    let proxy = body.web_crawler_proxy.trim().to_string();
    let search = normalize_search_front(&body.search_frontend_url);
    let flare = normalize_flaresolverr_url(&body.flaresolverr_url);
    save_settings(
        &state.pool,
        &[
            (KEY_PROXY, proxy),
            (KEY_SEARCH_FRONT, search),
            (KEY_FLARE, flare),
        ],
    )
    .await?;
    let mut out = site_settings_json(&state.pool).await?;
    if let Some(obj) = out.as_object_mut() {
        obj.insert("message".to_string(), json!("已保存"));
    }
    Ok(Json(out))
}

async fn count_table(pool: &PgPool, table: &str) -> Result<i64, AppError> {
    let sql = format!("SELECT count(*) FROM {table}");
    let n: i64 = sqlx::query_scalar(&sql).fetch_one(pool).await?;
    Ok(n)
}

async fn data_overview(State(state): State<AppState>, _user: AuthUser) -> Result<Json<Value>, AppError> {
    let resources = count_table(&state.pool, "article").await?;
    let resource_sources = count_table(&state.pool, "article_sources").await?;
    let links = count_table(&state.pool, "article_links").await?;
    let sources = count_table(&state.pool, "sources").await?;
    let import_jobs = count_table(&state.pool, "export_runs").await?;
    Ok(Json(json!({
        "overview": {
            "resources": resources,
            "resource_sources": resource_sources,
            "import_jobs": import_jobs,
            "crawl_pages": 0,
            "crawl_pending": 0,
            "crawl_boards": 0,
            "activity_logs": 0,
            "sources": sources,
            "links": links,
        },
        "crawler_running": false,
        "crawler_enabled": false,
    })))
}

fn backup_dir() -> PathBuf {
    std::env::var("BACKUP_DIR")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("data/backups"))
}

fn backup_file_info() -> Value {
    let path = backup_dir().join(BACKUP_FILENAME);
    match std::fs::metadata(&path) {
        Ok(meta) if meta.is_file() => {
            let mtime = meta
                .modified()
                .ok()
                .map(|t| chrono::DateTime::<Utc>::from(t).to_rfc3339());
            json!({
                "exists": true,
                "path": path.to_string_lossy(),
                "filename": BACKUP_FILENAME,
                "bytes": meta.len(),
                "mtime": mtime,
            })
        }
        _ => json!({
            "exists": false,
            "path": path.to_string_lossy(),
            "filename": BACKUP_FILENAME,
            "bytes": 0,
            "mtime": null,
        }),
    }
}

async fn backup_status_json(pool: &PgPool) -> Result<Value, AppError> {
    let enabled = matches!(
        get_setting(pool, KEY_BACKUP_ENABLED, "false").await?.as_str(),
        "1" | "true" | "yes" | "on"
    );
    let hour = get_setting(pool, KEY_BACKUP_HOUR, "3")
        .await?
        .parse::<i64>()
        .unwrap_or(3)
        .clamp(0, 23);
    let minute = get_setting(pool, KEY_BACKUP_MINUTE, "0")
        .await?
        .parse::<i64>()
        .unwrap_or(0)
        .clamp(0, 59);
    let last_ok = get_setting(pool, KEY_LAST_OK, "").await? == "1";
    let last_at = {
        let v = get_setting(pool, KEY_LAST_AT, "").await?;
        if v.is_empty() { Value::Null } else { json!(v) }
    };
    let last_error = {
        let v = get_setting(pool, KEY_LAST_ERROR, "").await?;
        if v.is_empty() { Value::Null } else { json!(v) }
    };
    let last_bytes = get_setting(pool, KEY_LAST_BYTES, "0")
        .await?
        .parse::<i64>()
        .unwrap_or(0);
    let last_run_date = {
        let v = get_setting(pool, KEY_LAST_RUN_DATE, "").await?;
        if v.is_empty() { Value::Null } else { json!(v) }
    };
    Ok(json!({
        "message": "success",
        "enabled": enabled,
        "hour": hour,
        "minute": minute,
        "last_ok": last_ok,
        "last_at": last_at,
        "last_error": last_error,
        "last_bytes": last_bytes,
        "last_run_date": last_run_date,
        "file": backup_file_info(),
        "busy": BACKUP_BUSY.load(Ordering::SeqCst),
        "import_job": job_snapshot(),
    }))
}

async fn get_backup(State(state): State<AppState>, user: AuthUser) -> Result<Json<Value>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    Ok(Json(backup_status_json(&state.pool).await?))
}

#[derive(Debug, Deserialize)]
struct BackupConfigBody {
    #[serde(default)]
    enabled: Option<bool>,
    #[serde(default)]
    hour: Option<i64>,
    #[serde(default)]
    minute: Option<i64>,
}

async fn put_backup(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<BackupConfigBody>,
) -> Result<Json<Value>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    if body.enabled.is_none() && body.hour.is_none() && body.minute.is_none() {
        return Err(AppError::bad_request("请至少提供 enabled / hour / minute 之一"));
    }
    let mut pairs: Vec<(&str, String)> = Vec::new();
    if let Some(enabled) = body.enabled {
        pairs.push((KEY_BACKUP_ENABLED, if enabled { "true" } else { "false" }.to_string()));
    }
    if let Some(hour) = body.hour {
        pairs.push((KEY_BACKUP_HOUR, hour.clamp(0, 23).to_string()));
    }
    if let Some(minute) = body.minute {
        pairs.push((KEY_BACKUP_MINUTE, minute.clamp(0, 59).to_string()));
    }
    save_settings(&state.pool, &pairs).await?;
    Ok(Json(backup_status_json(&state.pool).await?))
}

async fn write_last_status(
    pool: &PgPool,
    ok: bool,
    error: &str,
    nbytes: i64,
) -> Result<(), AppError> {
    let now = Utc::now();
    save_settings(
        pool,
        &[
            (KEY_LAST_OK, if ok { "1" } else { "0" }.to_string()),
            (KEY_LAST_AT, now.to_rfc3339()),
            (KEY_LAST_ERROR, error.chars().take(500).collect()),
            (KEY_LAST_BYTES, nbytes.to_string()),
            (KEY_LAST_RUN_DATE, now.format("%Y-%m-%d").to_string()),
        ],
    )
    .await
}

async fn dump_tables(pool: &PgPool) -> Result<(Value, i64), AppError> {
    let mut tables = serde_json::Map::new();
    let mut total_rows = 0i64;
    for table in BACKUP_TABLES {
        let sql = format!("SELECT COALESCE(json_agg(t), '[]'::json)::text FROM {table} t");
        let raw: String = sqlx::query_scalar(&sql).fetch_one(pool).await?;
        let value: Value = serde_json::from_str(&raw)
            .map_err(|e| AppError::internal(format!("解析备份表 {table} 失败: {e}")))?;
        if let Some(arr) = value.as_array() {
            total_rows += arr.len() as i64;
        }
        tables.insert(table.to_string(), value);
    }
    Ok((Value::Object(tables), total_rows))
}

async fn run_backup_once(pool: &PgPool) -> Result<Value, AppError> {
    let dir = backup_dir();
    std::fs::create_dir_all(&dir)
        .map_err(|e| AppError::internal(format!("创建备份目录失败: {e}")))?;
    let final_path = dir.join(BACKUP_FILENAME);
    let tmp_path = dir.join(format!("{BACKUP_FILENAME}.tmp"));

    let (tables, total_rows) = match dump_tables(pool).await {
        Ok(v) => v,
        Err(e) => {
            let _ = write_last_status(pool, false, &e.message, 0).await;
            return Err(e);
        }
    };
    let payload = json!({
        "format": BACKUP_FORMAT,
        "created_at": Utc::now().to_rfc3339(),
        "tables": tables,
    });
    let bytes = serde_json::to_vec(&payload).map_err(AppError::internal)?;
    let write_result = (|| -> std::io::Result<()> {
        let file = File::create(&tmp_path)?;
        let mut encoder = GzEncoder::new(file, Compression::default());
        encoder.write_all(&bytes)?;
        let mut file = encoder.finish()?;
        file.flush()?;
        std::fs::rename(&tmp_path, &final_path)?;
        Ok(())
    })();
    if let Err(e) = write_result {
        let _ = std::fs::remove_file(&tmp_path);
        let _ = write_last_status(pool, false, &format!("写入备份失败: {e}"), 0).await;
        return Err(AppError::internal(format!("写入备份失败: {e}")));
    }
    let nbytes = std::fs::metadata(&final_path).map(|m| m.len() as i64).unwrap_or(0);
    write_last_status(pool, true, "", nbytes).await?;
    Ok(json!({
        "message": "ok",
        "ok": true,
        "bytes": nbytes,
        "file": backup_file_info(),
        "result": {
            "rows": total_rows,
            "tables": BACKUP_TABLES,
            "format": BACKUP_FORMAT,
        }
    }))
}

async fn run_backup_handler(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    if BACKUP_BUSY
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(AppError::conflict("正在备份或导入，请稍候再试"));
    }
    let result = run_backup_once(&state.pool).await;
    BACKUP_BUSY.store(false, Ordering::SeqCst);
    match result {
        Ok(v) => Ok(Json(v)),
        Err(e) => Ok(Json(json!({
            "message": "failed",
            "ok": false,
            "bytes": 0,
            "error": e.message,
        }))),
    }
}

/// 每日自动备份调度：每 20 秒检查一次，到点且当日未执行时触发备份。
pub fn spawn_backup_scheduler(pool: PgPool) {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(std::time::Duration::from_secs(20));
        loop {
            ticker.tick().await;
            if let Err(e) = maybe_run_scheduled_backup(&pool).await {
                tracing::warn!(error = %e.message, "scheduled backup check failed");
            }
        }
    });
}

async fn maybe_run_scheduled_backup(pool: &PgPool) -> Result<(), AppError> {
    let enabled = matches!(
        get_setting(pool, KEY_BACKUP_ENABLED, "false").await?.as_str(),
        "1" | "true" | "yes" | "on"
    );
    if !enabled {
        return Ok(());
    }
    let hour = get_setting(pool, KEY_BACKUP_HOUR, "3")
        .await?
        .parse::<u32>()
        .unwrap_or(3)
        .min(23);
    let minute = get_setting(pool, KEY_BACKUP_MINUTE, "0")
        .await?
        .parse::<u32>()
        .unwrap_or(0)
        .min(59);
    let now = chrono::Local::now();
    if now.hour() != hour || now.minute() != minute {
        return Ok(());
    }
    let today = now.format("%Y-%m-%d").to_string();
    if get_setting(pool, KEY_LAST_RUN_DATE, "").await? == today {
        return Ok(());
    }
    if BACKUP_BUSY
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(());
    }
    let result = run_backup_once(pool).await;
    BACKUP_BUSY.store(false, Ordering::SeqCst);
    if let Err(e) = result {
        tracing::warn!(error = %e.message, "scheduled backup failed");
    }
    Ok(())
}

async fn import_status(
    State(_state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    let job = job_snapshot();
    Ok(Json(json!({
        "message": "success",
        "busy": BACKUP_BUSY.load(Ordering::SeqCst) || job.active,
        "import_job": job,
    })))
}

fn restore_tables<'a>(
    tx: &'a mut Transaction<'_, Postgres>,
    tables: &'a Value,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Value, AppError>> + Send + 'a>> {
    Box::pin(async move {
        for table in BACKUP_TABLES {
            let arr = tables.get(table).cloned().unwrap_or_else(|| json!([]));
            if !arr.is_array() {
                return Err(AppError::bad_request(format!("备份中 {table} 不是数组")));
            }
            let raw = serde_json::to_string(&arr).map_err(AppError::internal)?;
            let sql = format!("INSERT INTO {table} SELECT * FROM json_populate_recordset(null::{table}, $1::json)");
            sqlx::query(&sql).bind(raw).execute(&mut **tx).await?;
        }
        for (table, seq_col) in [("article_links", "id"), ("sources", "id")] {
            let sql = format!(
                "SELECT setval(pg_get_serial_sequence('{table}', '{seq_col}'), COALESCE(MAX({seq_col}), 0) + 1, false) FROM {table}"
            );
            sqlx::query(&sql).execute(&mut **tx).await?;
        }
        let mut stats = serde_json::Map::new();
        for table in BACKUP_TABLES {
            let sql = format!("SELECT count(*) FROM {table}");
            let n: i64 = sqlx::query_scalar(&sql).fetch_one(&mut **tx).await?;
            stats.insert(table.to_string(), json!(n));
        }
        Ok(Value::Object(stats))
    })
}

async fn import_backup(
    State(state): State<AppState>,
    user: AuthUser,
    mut multipart: Multipart,
) -> Result<Json<Value>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    let mut filename = String::new();
    let mut data: Option<Vec<u8>> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::bad_request(format!("解析上传文件失败: {e}")))?
    {
        if field.name() == Some("file") {
            filename = field.file_name().unwrap_or("backup.json.gz").to_string();
            let bytes = field
                .bytes()
                .await
                .map_err(|e| AppError::bad_request(format!("读取上传文件失败: {e}")))?;
            data = Some(bytes.to_vec());
            break;
        }
    }
    let Some(data) = data else {
        return Err(AppError::bad_request("未找到上传的备份文件"));
    };
    if BACKUP_BUSY
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(AppError::conflict("正在备份或导入，请稍候再试"));
    }
    let started_at = Utc::now().to_rfc3339();
    set_job(ImportJob {
        active: true,
        phase: "import".to_string(),
        percent: 10,
        message: "正在解析备份".to_string(),
        filename: Some(filename.clone()),
        processed: Some(0),
        total: None,
        ok: None,
        error: None,
        stats: None,
        started_at: Some(started_at.clone()),
        finished_at: None,
    });

    let result = async {
        let text = if data.len() >= 2 && data[0] == 0x1f && data[1] == 0x8b {
            let mut decoder = GzDecoder::new(&data[..]);
            let mut out = String::new();
            decoder
                .read_to_string(&mut out)
                .map_err(|e| AppError::bad_request(format!("解压备份失败: {e}")))?;
            out
        } else {
            String::from_utf8(data.clone())
                .map_err(|_| AppError::bad_request("备份文件既不是 gzip 也不是有效文本"))?
        };
        let payload: Value = serde_json::from_str(&text)
            .map_err(|e| AppError::bad_request(format!("备份内容不是有效 JSON: {e}")))?;
        let tables = payload
            .get("tables")
            .ok_or_else(|| AppError::bad_request("备份缺少 tables 字段"))?;
        let mut tx = state.pool.begin().await?;
        sqlx::query("DELETE FROM article_sources").execute(&mut *tx).await?;
        sqlx::query("DELETE FROM article_links").execute(&mut *tx).await?;
        sqlx::query("DELETE FROM article").execute(&mut *tx).await?;
        sqlx::query("DELETE FROM sources").execute(&mut *tx).await?;
        let stats = restore_tables(&mut tx, tables).await?;
        tx.commit().await?;
        Ok::<Value, AppError>(stats)
    }
    .await;

    BACKUP_BUSY.store(false, Ordering::SeqCst);
    let finished_at = Utc::now().to_rfc3339();
    match result {
        Ok(stats) => {
            let job = ImportJob {
                active: false,
                phase: "done".to_string(),
                percent: 100,
                message: "导入完成".to_string(),
                filename: Some(filename.clone()),
                processed: Some(1),
                total: Some(1),
                ok: Some(true),
                error: None,
                stats: Some(stats),
                started_at: Some(started_at),
                finished_at: Some(finished_at),
            };
            set_job(job.clone());
            Ok(Json(json!({
                "message": "导入完成",
                "started": false,
                "ok": true,
                "filename": filename,
                "bytes": data.len(),
                "import_job": job,
            })))
        }
        Err(e) => {
            let job = ImportJob {
                active: false,
                phase: "failed".to_string(),
                percent: 0,
                message: "导入失败".to_string(),
                filename: Some(filename.clone()),
                processed: Some(0),
                total: Some(0),
                ok: Some(false),
                error: Some(e.message.clone()),
                stats: None,
                started_at: Some(started_at),
                finished_at: Some(finished_at),
            };
            set_job(job);
            Err(e)
        }
    }
}

#[derive(Debug, Deserialize)]
struct ResetBody {
    #[serde(default)]
    confirm: String,
}

async fn reset_crawl(
    State(_state): State<AppState>,
    user: AuthUser,
    Json(body): Json<ResetBody>,
) -> Result<Json<Value>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    if body.confirm.trim() != "清空爬取" {
        return Err(AppError::bad_request("请在确认框输入「清空爬取」以继续"));
    }
    Ok(Json(json!({
        "message": "success",
        "scope": "crawl",
        "deleted": {
            "crawl_pages": 0,
            "crawl_pending": 0,
            "crawl_boards": 0,
            "activity_logs": 0,
        },
        "crawler_enabled": false,
    })))
}

async fn reset_resources(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<ResetBody>,
) -> Result<Json<Value>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    if body.confirm.trim() != "清空资源" {
        return Err(AppError::bad_request("请在确认框输入「清空资源」以继续"));
    }
    let resources = count_table(&state.pool, "article").await?;
    let resource_sources = count_table(&state.pool, "article_sources").await?;
    let mut tx = state.pool.begin().await?;
    sqlx::query("DELETE FROM article_sources").execute(&mut *tx).await?;
    sqlx::query("DELETE FROM article_links").execute(&mut *tx).await?;
    sqlx::query("DELETE FROM article").execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(json!({
        "message": "success",
        "scope": "resources",
        "deleted": {
            "resources": resources,
            "resource_sources": resource_sources,
            "import_jobs": 0,
        },
    })))
}
