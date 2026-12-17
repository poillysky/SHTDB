//! 资源包导出：生成 avdb 兼容的加密 zip（主 CSV + SHTDB 扩展 sidecar）。
//!
//! 兼容层：
//! - 内层 CSV 列名/顺序严格对齐 avdb `_article_export_columns()`
//! - 外层加密格式对齐 avdb `write_resource_library_archive`
//! 扩展层：
//! - `shtdb-extras.jsonl` 保存 avdb 没有的字段与多链接明细
//! - `shtdb-manifest.json` 保存包元信息

use std::collections::HashMap;
use std::io::{Cursor, Write};
use std::path::PathBuf;
use std::time::Duration;

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::Engine as _;
use chrono::{DateTime, Local, Utc};
use pbkdf2::pbkdf2_hmac;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::{FromRow, PgPool};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use axum::extract::State;
use axum::routing::{get, post};
use axum::{Json, Router};

use crate::auth::extractor::AuthUser;
use crate::error::AppError;
use crate::state::AppState;

/// 与 avdb 导出列完全一致（去掉 avdb 本机状态字段）。
const AVDB_COLUMNS: [&str; 19] = [
    "tid",
    "number",
    "title",
    "publish_date",
    "magnet",
    "telegram_resource_group",
    "telegram_message_date",
    "preview_images",
    "original_images",
    "detail_url",
    "size",
    "size_bytes",
    "section",
    "category",
    "website",
    "rejected",
    "resource_tags",
    "create_time",
    "update_time",
];

const AVDB_RESOURCE_MANIFEST: &str = "avdb-resource-library.json";
const AVDB_RESOURCE_PAYLOAD: &str = "avdb-resource-library.bin";
const AVDB_FORMAT: &str = "avdb-resource-library";
const AVDB_FORMAT_VERSION: u32 = 1;
const KDF_ITERATIONS: u32 = 200_000;
/// avdb 资源包固定密钥摘要（与 avdb `resource_zip_crypto.py` 保持一致）。
const PASSWORD_DIGEST_HEX: &str = "ca42e687df5818e2e88da0ff5b9fd2c60f7e22721f682b66c3e50485a00d06d5";
const EXTRAS_ENTRY: &str = "shtdb-extras.jsonl";
const SHTDB_MANIFEST_ENTRY: &str = "shtdb-manifest.json";

#[derive(Debug, Default, Deserialize)]
pub struct ExportRequest {
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub mode: Option<String>,
    /// 导出后是否立即发布到 GitHub Release
    #[serde(default)]
    pub publish: Option<bool>,
}

#[derive(Debug, Serialize)]
pub struct ExportResult {
    pub message: String,
    pub id: i64,
    pub filename: String,
    pub path: String,
    pub base_name: String,
    pub scope: String,
    pub mode: String,
    pub row_count: usize,
    pub bytes: usize,
    pub sha256: String,
    pub published: bool,
    pub release_tag: Option<String>,
    pub release_url: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct PublishResult {
    pub message: String,
    pub tag: String,
    pub release_url: String,
    pub asset_url: String,
    pub filename: String,
    pub bytes: usize,
}

#[derive(Debug, Serialize, FromRow)]
pub struct ExportRunDto {
    pub id: i64,
    pub scope: String,
    pub mode: String,
    pub base_name: String,
    pub row_count: i32,
    pub bytes: i64,
    pub sha256: Option<String>,
    pub status: String,
    pub error: Option<String>,
    pub release_tag: Option<String>,
    pub release_url: Option<String>,
    pub published_at: Option<DateTime<Utc>>,
    pub started_at: DateTime<Utc>,
    pub finished_at: Option<DateTime<Utc>>,
}

#[derive(Debug, FromRow)]
struct RunRow {
    scope: String,
    mode: String,
    base_name: String,
    row_count: i32,
    sha256: Option<String>,
    status: String,
}

#[derive(Debug, FromRow)]
struct ExportRow {
    tid: i64,
    number: Option<String>,
    title: String,
    publish_date: Option<String>,
    magnet: String,
    telegram_resource_group: Option<String>,
    telegram_message_date: Option<DateTime<Utc>>,
    preview_images: Option<String>,
    original_images: Option<String>,
    detail_url: Option<String>,
    size: Option<i32>,
    size_bytes: Option<i64>,
    section: String,
    category: Option<String>,
    website: Option<String>,
    rejected: bool,
    resource_tags: String,
    create_time: DateTime<Utc>,
    update_time: DateTime<Utc>,
    description: Option<String>,
    extract_password: Option<String>,
    import_outcome: Option<String>,
    forum_id: Option<String>,
    board_fid: Option<String>,
    board_name: Option<String>,
}

#[derive(Debug, FromRow)]
struct LinkRow {
    tid: i64,
    hash: String,
    link_kind: String,
    link: String,
    filename: Option<String>,
    size_bytes: Option<i64>,
    extension: Option<String>,
    preview_images: Option<String>,
    is_primary: bool,
    ordinal: i32,
}

#[derive(Debug, FromRow)]
struct SourceRow {
    tid: i64,
    source_key: String,
    source_type: String,
    source_url: Option<String>,
    forum_id: Option<String>,
    board_fid: Option<String>,
    board_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
struct ExtraLink {
    hash: String,
    link_kind: String,
    link: String,
    filename: Option<String>,
    size_bytes: Option<i64>,
    extension: Option<String>,
    preview_images: Option<String>,
    is_primary: bool,
    ordinal: i32,
}

#[derive(Debug, Clone, Serialize)]
struct ExtraSource {
    source_key: String,
    source_type: String,
    source_url: Option<String>,
    forum_id: Option<String>,
    board_fid: Option<String>,
    board_name: Option<String>,
}

#[derive(Debug, Serialize)]
struct ExtraRecord {
    tid: i64,
    description: Option<String>,
    extract_password: Option<String>,
    import_outcome: Option<String>,
    forum_id: Option<String>,
    board_fid: Option<String>,
    board_name: Option<String>,
    source_key: Option<String>,
    links: Vec<ExtraLink>,
    sources: Vec<ExtraSource>,
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/export/run", post(run_export_handler))
        .route("/api/export/runs", get(list_runs_handler))
        .route("/api/export/runs/{id}/publish", post(publish_run_handler))
}

async fn run_export_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<ExportRequest>,
) -> Result<Json<ExportResult>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    let publish = req.publish.unwrap_or(false);
    let mut out = run_export(
        &state.pool,
        ExportRequest {
            scope: req.scope,
            mode: req.mode,
            publish: None,
        },
    )
    .await?;
    if publish {
        let pubres = publish_run(&state.pool, out.id).await?;
        out.published = true;
        out.release_tag = Some(pubres.tag);
        out.release_url = Some(pubres.release_url);
        out.message = format!("{}；已发布到 GitHub Release", out.message);
    }
    Ok(Json(out))
}

async fn publish_run_handler(
    State(state): State<AppState>,
    user: AuthUser,
    axum::extract::Path(id): axum::extract::Path<i64>,
) -> Result<Json<PublishResult>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    Ok(Json(publish_run(&state.pool, id).await?))
}

async fn list_runs_handler(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<serde_json::Value>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    let runs = sqlx::query_as::<_, ExportRunDto>(
        "SELECT id, scope, mode, base_name, row_count, bytes, sha256, status, error, \
                release_tag, release_url, published_at, started_at, finished_at \
         FROM export_runs ORDER BY id DESC LIMIT 50",
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(json!({ "runs": runs })))
}

fn normalize_scope(raw: Option<&str>) -> Result<String, AppError> {
    let scope = raw.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("sehuatang");
    if scope == "all" {
        return Ok(scope.to_string());
    }
    if scope.len() > 32
        || !scope
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(AppError::bad_request("scope 只能包含字母、数字、下划线和短横线"));
    }
    Ok(scope.to_ascii_lowercase())
}

fn normalize_mode(raw: Option<&str>) -> Result<String, AppError> {
    match raw.map(str::trim).unwrap_or("full") {
        "" | "full" => Ok("full".to_string()),
        "recent30d" | "recent_30d" => Ok("recent30d".to_string()),
        _ => Err(AppError::bad_request("mode 仅支持 full 或 recent30d")),
    }
}

fn display_scope(scope: &str) -> String {
    match scope {
        "sehuatang" => "sehuatang".to_string(),
        "x1080x" => "X1080X".to_string(),
        "ltx" => "LTX".to_string(),
        "ltxjav" => "LTXJAV".to_string(),
        other => other.to_string(),
    }
}

async fn fetch_rows(pool: &PgPool, scope: &str, mode: &str) -> Result<Vec<ExportRow>, AppError> {
    let rows = sqlx::query_as::<_, ExportRow>(
        "SELECT tid, number, title, \
                to_char(publish_date, 'YYYY-MM-DD') AS publish_date, \
                magnet, telegram_resource_group, telegram_message_date, \
                preview_images, original_images, detail_url, size, size_bytes, \
                section, category, website, rejected, \
                resource_tags::text AS resource_tags, create_time, update_time, \
                description, extract_password, import_outcome, \
                forum_id, board_fid, board_name \
         FROM article \
         WHERE ($1::text = 'all' OR lower(coalesce(website, '')) = lower($1::text)) \
           AND ($2::text = 'full' \
                OR publish_date >= (CURRENT_DATE - INTERVAL '30 days') \
                OR update_time >= (now() - INTERVAL '30 days') \
                OR rejected) \
         ORDER BY tid DESC",
    )
    .bind(scope)
    .bind(mode)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

async fn fetch_links(pool: &PgPool, tids: &[i64]) -> Result<HashMap<i64, Vec<ExtraLink>>, AppError> {
    let mut out: HashMap<i64, Vec<ExtraLink>> = HashMap::new();
    if tids.is_empty() {
        return Ok(out);
    }
    let rows = sqlx::query_as::<_, LinkRow>(
        "SELECT tid, hash, link_kind, link, filename, size_bytes, extension, \
                preview_images, is_primary, ordinal \
         FROM article_links \
         WHERE tid = ANY($1::bigint[]) \
         ORDER BY tid, is_primary DESC, ordinal ASC, id ASC",
    )
    .bind(tids.to_vec())
    .fetch_all(pool)
    .await?;
    for row in rows {
        out.entry(row.tid).or_default().push(ExtraLink {
            hash: row.hash,
            link_kind: row.link_kind,
            link: row.link,
            filename: row.filename,
            size_bytes: row.size_bytes,
            extension: row.extension,
            preview_images: row.preview_images,
            is_primary: row.is_primary,
            ordinal: row.ordinal,
        });
    }
    Ok(out)
}

async fn fetch_sources(pool: &PgPool, tids: &[i64]) -> Result<HashMap<i64, Vec<ExtraSource>>, AppError> {
    let mut out: HashMap<i64, Vec<ExtraSource>> = HashMap::new();
    if tids.is_empty() {
        return Ok(out);
    }
    let rows = sqlx::query_as::<_, SourceRow>(
        "SELECT a.tid, s.key AS source_key, s.source_type, a.source_url, \
                a.forum_id, a.board_fid, a.board_name \
         FROM article_sources a \
         JOIN sources s ON s.id = a.source_id \
         WHERE a.tid = ANY($1::bigint[]) \
         ORDER BY a.tid, a.id",
    )
    .bind(tids.to_vec())
    .fetch_all(pool)
    .await?;
    for row in rows {
        out.entry(row.tid).or_default().push(ExtraSource {
            source_key: row.source_key,
            source_type: row.source_type,
            source_url: row.source_url,
            forum_id: row.forum_id,
            board_fid: row.board_fid,
            board_name: row.board_name,
        });
    }
    Ok(out)
}

fn build_csv(rows: &[ExportRow]) -> Result<Vec<u8>, AppError> {
    let mut buf: Vec<u8> = Vec::new();
    // 与 avdb 一致：UTF-8 BOM + CRLF
    buf.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
    {
        let mut writer = csv::WriterBuilder::new()
            .terminator(csv::Terminator::CRLF)
            .from_writer(&mut buf);
        writer
            .write_record(AVDB_COLUMNS.iter())
            .map_err(AppError::internal)?;
        for row in rows {
            let tags = if row.resource_tags.trim().is_empty() {
                "[]".to_string()
            } else {
                row.resource_tags.clone()
            };
            let fields = [
                row.tid.to_string(),
                row.number.clone().unwrap_or_default(),
                row.title.clone(),
                row.publish_date.clone().unwrap_or_default(),
                row.magnet.clone(),
                row.telegram_resource_group.clone().unwrap_or_default(),
                row.telegram_message_date
                    .map(|d| d.to_rfc3339())
                    .unwrap_or_default(),
                row.preview_images.clone().unwrap_or_default(),
                row.original_images.clone().unwrap_or_default(),
                row.detail_url.clone().unwrap_or_default(),
                row.size.map(|v| v.to_string()).unwrap_or_default(),
                row.size_bytes.map(|v| v.to_string()).unwrap_or_default(),
                row.section.clone(),
                row.category.clone().unwrap_or_default(),
                row.website.clone().unwrap_or_default(),
                if row.rejected { "true" } else { "false" }.to_string(),
                tags,
                row.create_time.to_rfc3339(),
                row.update_time.to_rfc3339(),
            ];
            writer
                .write_record(fields.iter().map(|s| s.as_str()))
                .map_err(AppError::internal)?;
        }
        writer.flush().map_err(AppError::internal)?;
    }
    Ok(buf)
}

fn build_sidecar(
    rows: &[ExportRow],
    links: &HashMap<i64, Vec<ExtraLink>>,
    sources: &HashMap<i64, Vec<ExtraSource>>,
) -> Result<String, AppError> {
    let mut out = String::new();
    for row in rows {
        let row_sources = sources.get(&row.tid).cloned().unwrap_or_default();
        let rec = ExtraRecord {
            tid: row.tid,
            description: row.description.clone(),
            extract_password: row.extract_password.clone(),
            import_outcome: row.import_outcome.clone(),
            forum_id: row.forum_id.clone(),
            board_fid: row.board_fid.clone(),
            board_name: row.board_name.clone(),
            source_key: row_sources.first().map(|s| s.source_key.clone()),
            links: links.get(&row.tid).cloned().unwrap_or_default(),
            sources: row_sources,
        };
        let line = serde_json::to_string(&rec).map_err(AppError::internal)?;
        out.push_str(&line);
        out.push('\n');
    }
    Ok(out)
}

fn build_inner_zip(
    base_name: &str,
    csv_bytes: &[u8],
    sidecar: &str,
    manifest: &serde_json::Value,
) -> Result<Vec<u8>, AppError> {
    let mut zw = ZipWriter::new(Cursor::new(Vec::new()));
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    zw.start_file(format!("{base_name}.csv"), deflated)
        .map_err(AppError::internal)?;
    zw.write_all(csv_bytes).map_err(AppError::internal)?;
    zw.start_file(EXTRAS_ENTRY, deflated)
        .map_err(AppError::internal)?;
    zw.write_all(sidecar.as_bytes())
        .map_err(AppError::internal)?;
    zw.start_file(SHTDB_MANIFEST_ENTRY, deflated)
        .map_err(AppError::internal)?;
    zw.write_all(manifest.to_string().as_bytes())
        .map_err(AppError::internal)?;
    let cursor = zw.finish().map_err(AppError::internal)?;
    Ok(cursor.into_inner())
}

fn encrypt_avdb_archive(inner_zip: &[u8], original_filename: &str) -> Result<Vec<u8>, AppError> {
    let password_digest = hex::decode(PASSWORD_DIGEST_HEX).map_err(AppError::internal)?;
    let mut salt = [0u8; 16];
    rand::rngs::OsRng.fill_bytes(&mut salt);
    let mut nonce_bytes = [0u8; 12];
    rand::rngs::OsRng.fill_bytes(&mut nonce_bytes);

    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(&password_digest, &salt, KDF_ITERATIONS, &mut key);

    let cipher = Aes256Gcm::new_from_slice(&key).map_err(AppError::internal)?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let encrypted = cipher
        .encrypt(nonce, inner_zip)
        .map_err(AppError::internal)?;
    if encrypted.len() < 16 {
        return Err(AppError::internal("加密结果异常"));
    }
    let split = encrypted.len() - 16;
    let (ciphertext, tag) = encrypted.split_at(split);

    let engine = base64::engine::general_purpose::STANDARD;
    let manifest = json!({
        "format": AVDB_FORMAT,
        "version": AVDB_FORMAT_VERSION,
        "algorithm": "AES-256-GCM",
        "kdf": "PBKDF2-HMAC-SHA256",
        "iterations": KDF_ITERATIONS,
        "salt": engine.encode(salt),
        "nonce": engine.encode(nonce_bytes),
        "tag": engine.encode(tag),
        "payload": AVDB_RESOURCE_PAYLOAD,
        "original_filename": original_filename,
    });
    let manifest_bytes = serde_json::to_vec(&manifest).map_err(AppError::internal)?;

    let mut zw = ZipWriter::new(Cursor::new(Vec::new()));
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    zw.start_file(AVDB_RESOURCE_PAYLOAD, stored)
        .map_err(AppError::internal)?;
    zw.write_all(ciphertext).map_err(AppError::internal)?;
    zw.start_file(AVDB_RESOURCE_MANIFEST, deflated)
        .map_err(AppError::internal)?;
    zw.write_all(&manifest_bytes).map_err(AppError::internal)?;
    let cursor = zw.finish().map_err(AppError::internal)?;
    Ok(cursor.into_inner())
}

pub async fn run_export(pool: &PgPool, req: ExportRequest) -> Result<ExportResult, AppError> {
    let scope = normalize_scope(req.scope.as_deref())?;
    let mode = normalize_mode(req.mode.as_deref())?;
    let rows = fetch_rows(pool, &scope, &mode).await?;
    let count = rows.len();
    let timestamp = Local::now().format("%Y-%m-%d-%H-%M-%S").to_string();
    let display = display_scope(&scope);
    let base_name = if mode == "recent30d" {
        format!("30D_{display}_{timestamp}")
    } else {
        format!("All_{display}_{count}_{timestamp}")
    };

    let run_id: i64 = sqlx::query_scalar(
        "INSERT INTO export_runs (scope, mode, base_name, status) \
         VALUES ($1, $2, $3, 'running') RETURNING id",
    )
    .bind(&scope)
    .bind(&mode)
    .bind(&base_name)
    .fetch_one(pool)
    .await?;

    let build_result: Result<(Vec<u8>, String), AppError> = async {
        let tids: Vec<i64> = rows.iter().map(|r| r.tid).collect();
        let links = fetch_links(pool, &tids).await?;
        let sources = fetch_sources(pool, &tids).await?;
        let csv_bytes = build_csv(&rows)?;
        let sidecar = build_sidecar(&rows, &links, &sources)?;
        let manifest = json!({
            "format": "shtdb-resource-package",
            "version": 1,
            "avdb_compatible": true,
            "base_name": base_name,
            "scope": scope,
            "mode": mode,
            "row_count": count,
            "exported_at": Utc::now().to_rfc3339(),
            "columns": AVDB_COLUMNS,
            "extras": EXTRAS_ENTRY,
        });
        let inner = build_inner_zip(&base_name, &csv_bytes, &sidecar, &manifest)?;
        let outer = encrypt_avdb_archive(&inner, &format!("{base_name}.zip"))?;
        Ok((outer, base_name.clone()))
    }
    .await;

    let (outer, _) = match build_result {
        Ok(v) => v,
        Err(e) => {
            let _ = sqlx::query(
                "UPDATE export_runs SET status = 'failed', error = $2, finished_at = now() WHERE id = $1",
            )
            .bind(run_id)
            .bind(&e.message)
            .execute(pool)
            .await;
            return Err(e);
        }
    };

    let sha256 = hex::encode(Sha256::digest(&outer));
    let export_dir = PathBuf::from(
        std::env::var("EXPORT_DIR").unwrap_or_else(|_| "data/exports".to_string()),
    );
    if let Err(e) = std::fs::create_dir_all(&export_dir) {
        let msg = format!("创建导出目录失败: {e}");
        let _ = sqlx::query(
            "UPDATE export_runs SET status = 'failed', error = $2, finished_at = now() WHERE id = $1",
        )
        .bind(run_id)
        .bind(&msg)
        .execute(pool)
        .await;
        return Err(AppError::internal(msg));
    }
    let filename = format!("{base_name}.zip");
    let path = export_dir.join(&filename);
    if let Err(e) = std::fs::write(&path, &outer) {
        let msg = format!("写入导出文件失败: {e}");
        let _ = sqlx::query(
            "UPDATE export_runs SET status = 'failed', error = $2, finished_at = now() WHERE id = $1",
        )
        .bind(run_id)
        .bind(&msg)
        .execute(pool)
        .await;
        return Err(AppError::internal(msg));
    }

    sqlx::query(
        "UPDATE export_runs SET row_count = $2, bytes = $3, sha256 = $4, \
         status = 'done', finished_at = now() WHERE id = $1",
    )
    .bind(run_id)
    .bind(count as i32)
    .bind(outer.len() as i64)
    .bind(&sha256)
    .execute(pool)
    .await?;

    Ok(ExportResult {
        message: format!("导出完成：{count} 条资源"),
        id: run_id,
        filename,
        path: path.to_string_lossy().to_string(),
        base_name,
        scope,
        mode,
        row_count: count,
        bytes: outer.len(),
        sha256,
        published: false,
        release_tag: None,
        release_url: None,
    })
}

fn env_trim(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn validate_repo(repo: &str) -> Result<(String, String), AppError> {
    let parts: Vec<&str> = repo.split('/').collect();
    if parts.len() != 2
        || parts.iter().any(|p| {
            p.is_empty()
                || !p
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
        })
    {
        return Err(AppError::bad_request("GITHUB_REPO 格式应为 owner/repo"));
    }
    Ok((parts[0].to_string(), parts[1].to_string()))
}

fn github_headers(token: &str, accept: &str) -> reqwest::header::HeaderMap {
    use reqwest::header::{HeaderMap, HeaderValue};
    let mut headers = HeaderMap::new();
    if let Ok(v) = HeaderValue::from_str(&format!("Bearer {token}")) {
        headers.insert(reqwest::header::AUTHORIZATION, v);
    }
    if let Ok(v) = HeaderValue::from_str(accept) {
        headers.insert(reqwest::header::ACCEPT, v);
    }
    headers.insert(
        reqwest::header::USER_AGENT,
        HeaderValue::from_static("SHTDB-Release"),
    );
    headers.insert(
        reqwest::header::HeaderName::from_static("x-github-api-version"),
        HeaderValue::from_static("2022-11-28"),
    );
    headers
}

async fn upload_release_asset(
    client: &reqwest::Client,
    upload_url: &str,
    headers: &reqwest::header::HeaderMap,
    filename: &str,
    bytes: Vec<u8>,
) -> Result<(reqwest::StatusCode, serde_json::Value), AppError> {
    let resp = client
        .post(upload_url)
        .query(&[("name", filename)])
        .headers(headers.clone())
        .header(reqwest::header::CONTENT_TYPE, "application/zip")
        .body(bytes)
        .send()
        .await
        .map_err(AppError::internal)?;
    let status = resp.status();
    let body: serde_json::Value = resp.json().await.unwrap_or(serde_json::Value::Null);
    Ok((status, body))
}

/// 把已完成的导出包发布到 GitHub Release（目标仓库默认 `poillysky/SHTDB`）。
pub async fn publish_run(pool: &PgPool, run_id: i64) -> Result<PublishResult, AppError> {
    let run = sqlx::query_as::<_, RunRow>(
        "SELECT scope, mode, base_name, row_count, sha256, status FROM export_runs WHERE id = $1",
    )
    .bind(run_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::not_found("导出记录不存在"))?;
    if run.status != "done" {
        return Err(AppError::bad_request("只有已完成的导出才能发布"));
    }
    let token = env_trim("GITHUB_TOKEN")
        .ok_or_else(|| AppError::bad_request("未配置 GITHUB_TOKEN，无法发布到 GitHub"))?;
    let repo_raw = env_trim("GITHUB_REPO").unwrap_or_else(|| "poillysky/SHTDB".to_string());
    let (owner, repo_name) = validate_repo(&repo_raw)?;
    let repo = format!("{owner}/{repo_name}");
    let api_base = env_trim("GITHUB_API_BASE").unwrap_or_else(|| "https://api.github.com".to_string());
    let api_base = api_base.trim_end_matches('/').to_string();
    let upload_base =
        env_trim("GITHUB_UPLOAD_BASE").unwrap_or_else(|| "https://uploads.github.com".to_string());
    let upload_base = upload_base.trim_end_matches('/').to_string();

    let export_dir = PathBuf::from(env_trim("EXPORT_DIR").unwrap_or_else(|| "data/exports".to_string()));
    let filename = format!("{}.zip", run.base_name);
    let path = export_dir.join(&filename);
    let bytes = std::fs::read(&path)
        .map_err(|e| AppError::internal(format!("读取导出文件失败: {e}")))?;

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(AppError::internal)?;
    let tag = run.base_name.clone();
    let body_text = format!(
        "SHTDB 资源包\n\n- scope: {}\n- mode: {}\n- rows: {}\n- sha256: {}",
        run.scope,
        run.mode,
        run.row_count,
        run.sha256.as_deref().unwrap_or("")
    );

    // 1) 创建 Release；已存在同名 tag 时复用
    let release_api = format!("{api_base}/repos/{repo}/releases");
    let resp = client
        .post(&release_api)
        .headers(github_headers(&token, "application/vnd.github+json"))
        .json(&json!({
            "tag_name": tag,
            "name": tag,
            "body": body_text,
            "draft": false,
            "prerelease": false,
        }))
        .send()
        .await
        .map_err(AppError::internal)?;
    let status = resp.status();
    let release_json: serde_json::Value = resp.json().await.unwrap_or(serde_json::Value::Null);
    let (release_id, release_url) = if status.is_success() {
        (
            release_json.get("id").and_then(|v| v.as_i64()),
            release_json
                .get("html_url")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string(),
        )
    } else if status.as_u16() == 422 {
        let get_resp = client
            .get(format!("{api_base}/repos/{repo}/releases/tags/{tag}"))
            .headers(github_headers(&token, "application/vnd.github+json"))
            .send()
            .await
            .map_err(AppError::internal)?;
        if !get_resp.status().is_success() {
            return Err(AppError::internal(format!(
                "创建 GitHub Release 失败: {status} {release_json}"
            )));
        }
        let existing: serde_json::Value = get_resp.json().await.unwrap_or(serde_json::Value::Null);
        (
            existing.get("id").and_then(|v| v.as_i64()),
            existing
                .get("html_url")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string(),
        )
    } else {
        return Err(AppError::internal(format!(
            "创建 GitHub Release 失败: {status} {release_json}"
        )));
    };
    let release_id = release_id.ok_or_else(|| AppError::internal("GitHub Release 响应缺少 id"))?;

    // 2) 上传资产；同名资产已存在时先删除再重传
    let upload_url = format!("{upload_base}/repos/{repo}/releases/{release_id}/assets");
    let upload_headers = github_headers(&token, "application/vnd.github+json");
    let (mut up_status, mut up_json) = upload_release_asset(
        &client,
        &upload_url,
        &upload_headers,
        &filename,
        bytes.clone(),
    )
    .await?;
    if up_status.as_u16() == 422 {
        let assets_resp = client
            .get(format!("{api_base}/repos/{repo}/releases/{release_id}/assets"))
            .headers(github_headers(&token, "application/vnd.github+json"))
            .send()
            .await
            .map_err(AppError::internal)?;
        let assets: serde_json::Value = assets_resp.json().await.unwrap_or(serde_json::Value::Null);
        if let Some(arr) = assets.as_array() {
            if let Some(asset) = arr
                .iter()
                .find(|a| a.get("name").and_then(|v| v.as_str()) == Some(filename.as_str()))
            {
                if let Some(asset_id) = asset.get("id").and_then(|v| v.as_i64()) {
                    let _ = client
                        .delete(format!("{api_base}/repos/{repo}/releases/assets/{asset_id}"))
                        .headers(github_headers(&token, "application/vnd.github+json"))
                        .send()
                        .await;
                }
            }
        }
        let retry = upload_release_asset(
            &client,
            &upload_url,
            &upload_headers,
            &filename,
            bytes.clone(),
        )
        .await?;
        up_status = retry.0;
        up_json = retry.1;
    }
    if !up_status.is_success() {
        return Err(AppError::internal(format!(
            "上传 GitHub Release 资产失败: {up_status} {up_json}"
        )));
    }
    let asset_url = up_json
        .get("browser_download_url")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();

    sqlx::query(
        "UPDATE export_runs SET release_tag = $2, release_url = $3, published_at = now() WHERE id = $1",
    )
    .bind(run_id)
    .bind(&tag)
    .bind(&release_url)
    .execute(pool)
    .await?;

    Ok(PublishResult {
        message: format!("已发布到 GitHub Release：{tag}"),
        tag,
        release_url,
        asset_url,
        filename,
        bytes: bytes.len(),
    })
}
