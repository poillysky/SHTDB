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
    pub started_at: DateTime<Utc>,
    pub finished_at: Option<DateTime<Utc>>,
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
}

async fn run_export_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<ExportRequest>,
) -> Result<Json<ExportResult>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    Ok(Json(run_export(&state.pool, req).await?))
}

async fn list_runs_handler(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<serde_json::Value>, AppError> {
    if !user.is_admin() {
        return Err(AppError::forbidden("没有权限执行此操作"));
    }
    let runs = sqlx::query_as::<_, ExportRunDto>(
        "SELECT id, scope, mode, base_name, row_count, bytes, sha256, status, error, started_at, finished_at \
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
    })
}
