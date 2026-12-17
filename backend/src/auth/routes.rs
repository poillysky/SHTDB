use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::{get, post};
use axum::{Json, Router};

use crate::error::AppError;
use crate::state::AppState;

use super::extractor::{bearer_token, AuthUser};
use super::models::*;
use super::service;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/auth/status", get(status))
        .route("/api/auth/setup", post(setup))
        .route("/api/auth/login", post(login))
        .route("/api/auth/logout", post(logout))
        .route("/api/auth/credentials", post(update_credentials))
        .route("/api/auth/users", get(list_users).post(create_user))
        .route("/api/auth/users/{id}", axum::routing::put(update_user).delete(delete_user))
}

fn require_admin(user: &AuthUser) -> Result<(), AppError> {
    if user.is_admin() {
        Ok(())
    } else {
        Err(AppError::forbidden("没有权限执行此操作"))
    }
}

async fn status(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<AuthStatusResponse>, AppError> {
    let token = bearer_token(&headers);
    let out = service::status(&state.pool, token.as_deref()).await?;
    Ok(Json(out))
}

async fn setup(
    State(state): State<AppState>,
    Json(req): Json<SetupRequest>,
) -> Result<Json<OkResponse>, AppError> {
    Ok(Json(service::setup(&state.pool, req).await?))
}

async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> Result<Json<LoginResponse>, AppError> {
    Ok(Json(service::login(&state.pool, req).await?))
}

async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<OkResponse>, AppError> {
    let token = bearer_token(&headers);
    Ok(Json(service::logout(&state.pool, token.as_deref()).await?))
}

async fn update_credentials(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<CredentialsRequest>,
) -> Result<Json<OkResponse>, AppError> {
    Ok(Json(service::update_credentials(&state.pool, user.id, req).await?))
}

async fn list_users(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<UsersResponse>, AppError> {
    require_admin(&user)?;
    Ok(Json(service::list_users(&state.pool).await?))
}

async fn create_user(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<CreateUserRequest>,
) -> Result<Json<MessageUserResponse>, AppError> {
    require_admin(&user)?;
    Ok(Json(service::create_user(&state.pool, req).await?))
}

async fn update_user(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
    Json(req): Json<UpdateUserRequest>,
) -> Result<Json<MessageUserResponse>, AppError> {
    require_admin(&user)?;
    Ok(Json(service::update_user(&state.pool, user.id, id, req).await?))
}

async fn delete_user(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
) -> Result<Json<MessageResponse>, AppError> {
    require_admin(&user)?;
    Ok(Json(service::delete_user(&state.pool, user.id, id).await?))
}
