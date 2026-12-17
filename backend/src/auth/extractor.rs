use axum::extract::FromRequestParts;
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use axum::http::HeaderMap;

use crate::error::AppError;
use crate::state::AppState;

use super::password::hash_token;
use super::repo;

#[derive(Debug, Clone)]
pub struct AuthUser {
    pub id: i64,
    pub roles: Vec<String>,
}

impl AuthUser {
    pub fn is_admin(&self) -> bool {
        self.roles.iter().any(|r| r == "admin")
    }
}

pub fn bearer_token(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(AUTHORIZATION)?.to_str().ok()?;
    let (scheme, token) = raw.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("bearer") {
        return None;
    }
    let token = token.trim();
    if token.is_empty() {
        None
    } else {
        Some(token.to_string())
    }
}

pub async fn authenticate(pool: &sqlx::PgPool, token: &str) -> Result<Option<AuthUser>, AppError> {
    let Some(row) = repo::session_user(pool, &hash_token(token)).await? else {
        return Ok(None);
    };
    let roles = repo::roles_for_user(pool, row.id).await?;
    Ok(Some(AuthUser {
        id: row.id,
        roles,
    }))
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = bearer_token(&parts.headers)
            .ok_or_else(|| AppError::unauthorized("请先登录"))?;
        authenticate(&state.pool, &token)
            .await?
            .ok_or_else(|| AppError::unauthorized("登录已过期，请重新登录"))
    }
}
