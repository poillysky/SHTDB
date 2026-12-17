//! 用户系统之外的最小占位接口：让前端登录后首屏不报错。
//! 后续按模块逐个替换为真实实现。

use std::collections::HashMap;
use std::convert::Infallible;
use std::time::Duration;

use axum::extract::{Query, State};
use axum::http::HeaderMap;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::stream::{iter, pending, StreamExt};
use serde_json::{json, Value};

use crate::auth::extractor::{authenticate, bearer_token};
use crate::error::AppError;
use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/healthz", get(healthz))
        .route("/api/info", get(info))
        .route("/api/system", get(system))
        .route("/api/events", get(events_sse))
        .route("/api/events/history", get(events_history))
        .route("/api/events/clear", post(events_clear))
        .route("/api/resources/recent", get(resources_recent))
        .route("/api/resources/ids", get(resources_ids))
        .route("/api/crawler/status", get(crawler_status))
        .route("/api/forum/rules", get(forum_rules))
        .route("/api/settings", get(get_settings).put(put_settings))
        .route("/api/system/data-overview", get(data_overview))
        .route("/api/system/backup", get(backup_status))
        .route("/api/system/backup/import/status", get(backup_import_status))
        .route("/api/system/reset-crawl", post(reset_stub))
        .route("/api/system/reset-resources", post(reset_stub))
        .route("/api/crawler/activity/clear", post(activity_clear))
}

async fn healthz() -> Json<Value> {
    Json(json!({ "status": "ok" }))
}

async fn info(State(state): State<AppState>) -> Json<Value> {
    Json(json!({
        "name": "SHTDB",
        "version": env!("CARGO_PKG_VERSION"),
        "api_version": "v1",
        "build": "dev",
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "uptime_ms": state.started_at.elapsed().as_millis() as i64,
        "auth_enabled": true,
        "config_version": 0,
    }))
}

async fn system(State(state): State<AppState>) -> Json<Value> {
    Json(json!({
        "resources_total": 0,
        "sources_total": 0,
        "tasks_running": 0,
        "uptime_sec": state.started_at.elapsed().as_secs(),
    }))
}

async fn events_history(Query(q): Query<HashMap<String, String>>) -> Json<Value> {
    let _ = q;
    Json(json!({ "events": [], "last_seq": 0, "backlog": 0 }))
}

async fn events_clear() -> Json<Value> {
    Json(json!({ "ok": true, "cleared": 0 }))
}

async fn events_sse(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<HashMap<String, String>>,
) -> Result<impl IntoResponse, AppError> {
    let token = bearer_token(&headers).or_else(|| q.get("token").cloned());
    let Some(token) = token else {
        return Err(AppError::unauthorized("请先登录"));
    };
    if authenticate(&state.pool, &token).await?.is_none() {
        return Err(AppError::unauthorized("登录已过期，请重新登录"));
    }
    let snapshot = Event::default()
        .event("snapshot")
        .data(json!({ "version": 0, "events": [] }).to_string());
    let stream = iter([Ok::<Event, Infallible>(snapshot)])
        .chain(pending::<Result<Event, Infallible>>());
    Ok(Sse::new(stream).keep_alive(KeepAlive::new().interval(Duration::from_secs(15))))
}

async fn resources_recent(Query(q): Query<HashMap<String, String>>) -> Json<Value> {
    let page: u64 = q.get("page").and_then(|v| v.parse().ok()).unwrap_or(1);
    let page_size: u64 = q.get("page_size").and_then(|v| v.parse().ok()).unwrap_or(30);
    Json(json!({
        "items": [],
        "count": 0,
        "total": 0,
        "page": page,
        "page_size": page_size,
        "pages": 0,
        "boards": null,
        "facets": { "sources": {}, "boards": [], "forums": [], "results": {} },
    }))
}

async fn resources_ids() -> Json<Value> {
    Json(json!({
        "items": [],
        "count": 0,
        "total": 0,
        "limit": 5000,
        "truncated": false,
        "ids": [],
        "hashes": [],
    }))
}

async fn crawler_status() -> Json<Value> {
    Json(json!({
        "forum_id": "sehuatang",
        "active_forum_id": "sehuatang",
        "enabled": false,
        "active_board_fid": "",
        "interval_minutes": 0,
        "interval_label": "连续无间隔",
        "running": false,
        "looping": false,
        "phase": "idle",
        "activity": [],
        "boards": [],
        "metrics": {},
    }))
}

async fn forum_rules() -> Json<Value> {
    Json(json!({
        "active_forum_id": "sehuatang",
        "forums": [],
        "forum_configs": {},
    }))
}

async fn get_settings() -> Json<Value> {
    Json(json!({
        "web_crawler_proxy": "",
        "search_frontend_url": "http://localhost:3010",
        "flaresolverr_url": "",
        "crawl_interval_label": "连续无间隔",
    }))
}

async fn put_settings() -> Json<Value> {
    Json(json!({
        "message": "已保存",
        "web_crawler_proxy": "",
        "search_frontend_url": "http://localhost:3010",
        "flaresolverr_url": "",
        "crawl_interval_label": "连续无间隔",
    }))
}

async fn data_overview() -> Json<Value> {
    Json(json!({
        "overview": {
            "resources": 0,
            "resource_sources": 0,
            "import_jobs": 0,
            "crawl_pages": 0,
            "crawl_pending": 0,
            "crawl_boards": 0,
            "activity_logs": 0,
        },
        "crawler_running": false,
        "crawler_enabled": false,
    }))
}

async fn backup_status() -> Json<Value> {
    Json(json!({
        "enabled": false,
        "hour": 3,
        "minute": 0,
        "file": { "exists": false, "bytes": 0 },
    }))
}

async fn backup_import_status() -> Json<Value> {
    Json(json!({
        "busy": false,
        "import_job": { "active": false, "phase": "idle", "percent": 0, "message": "" },
    }))
}

async fn reset_stub() -> Json<Value> {
    Json(json!({ "message": "暂未实现" }))
}

async fn activity_clear() -> Json<Value> {
    Json(json!({ "message": "活动日志已清空", "deleted": 0, "activity": [] }))
}
