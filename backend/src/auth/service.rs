use std::collections::HashSet;

use chrono::{Duration, Utc};
use sqlx::PgPool;

use crate::error::AppError;

use super::models::*;
use super::password::{generate_token, hash_password, hash_token, verify_password};
use super::repo::{self, UserWithRolesRow};

const SESSION_DAYS: i64 = 30;

fn validate_username(username: &str) -> Result<String, AppError> {
    let u = username.trim();
    if u.is_empty() {
        return Err(AppError::bad_request("请输入用户名"));
    }
    if u.chars().count() > 64 {
        return Err(AppError::bad_request("用户名不能超过 64 个字符"));
    }
    Ok(u.to_string())
}

fn validate_password(password: &str) -> Result<(), AppError> {
    if password.chars().count() < 6 {
        return Err(AppError::bad_request("密码至少 6 位"));
    }
    let has_letter = password.chars().any(|c| c.is_ascii_alphabetic());
    let has_digit = password.chars().any(|c| c.is_ascii_digit());
    if !has_letter || !has_digit {
        return Err(AppError::bad_request("密码需同时包含字母和数字"));
    }
    Ok(())
}

async fn validate_roles(pool: &PgPool, roles: &[String]) -> Result<Vec<String>, AppError> {
    let available: HashSet<String> = repo::list_roles(pool)
        .await?
        .into_iter()
        .map(|r| r.name)
        .collect();
    let mut out = Vec::new();
    for role in roles {
        if !available.contains(role) {
            return Err(AppError::bad_request(format!("未知角色：{role}")));
        }
        if !out.contains(role) {
            out.push(role.clone());
        }
    }
    Ok(out)
}

fn to_dto(row: UserWithRolesRow) -> ManagedUserDto {
    ManagedUserDto {
        id: row.id,
        username: row.username,
        display_name: row.display_name,
        is_active: row.is_active,
        roles: row.roles,
        created_at: row.created_at,
        last_login_at: row.last_login_at,
    }
}

pub async fn status(pool: &PgPool, token: Option<&str>) -> Result<AuthStatusResponse, AppError> {
    let has_users = repo::has_any_user(pool).await?;
    let session_count = repo::count_active_sessions(pool).await?;
    let username = match token {
        Some(t) => repo::session_user(pool, &hash_token(t))
            .await?
            .map(|u| u.username),
        None => None,
    };
    Ok(AuthStatusResponse {
        enabled: true,
        needs_setup: !has_users,
        has_password: has_users,
        session_count,
        username,
    })
}

pub async fn setup(pool: &PgPool, req: SetupRequest) -> Result<OkResponse, AppError> {
    if repo::has_any_user(pool).await? {
        return Err(AppError::conflict("管理员账号已初始化，请直接登录"));
    }
    let username = validate_username(&req.username)?;
    validate_password(&req.password)?;
    let hash = hash_password(&req.password)?;
    repo::create_user(pool, &username, &hash, None, &["admin".to_string()]).await?;
    Ok(OkResponse {
        ok: true,
        username: Some(username),
    })
}

pub async fn login(pool: &PgPool, req: LoginRequest) -> Result<LoginResponse, AppError> {
    let username = req.username.trim();
    let user = repo::find_user_by_username(pool, username)
        .await?
        .ok_or_else(|| AppError::unauthorized("用户名或密码错误"))?;
    if !user.is_active {
        return Err(AppError::forbidden("账号已停用"));
    }
    if !verify_password(&req.password, &user.password_hash) {
        return Err(AppError::unauthorized("用户名或密码错误"));
    }
    let token = generate_token();
    let expires_at = Utc::now() + Duration::days(SESSION_DAYS);
    repo::insert_session(pool, user.id, &hash_token(&token), expires_at).await?;
    repo::update_last_login(pool, user.id).await?;
    Ok(LoginResponse {
        token,
        expires_ms: expires_at.timestamp_millis(),
    })
}

pub async fn logout(pool: &PgPool, token: Option<&str>) -> Result<OkResponse, AppError> {
    if let Some(t) = token {
        let _ = repo::delete_session(pool, &hash_token(t)).await;
    }
    Ok(OkResponse {
        ok: true,
        username: None,
    })
}

pub async fn update_credentials(
    pool: &PgPool,
    user_id: i64,
    req: CredentialsRequest,
) -> Result<OkResponse, AppError> {
    let username = validate_username(&req.username)?;
    validate_password(&req.password)?;
    if let Some(existing) = repo::find_user_by_username(pool, &username).await? {
        if existing.id != user_id {
            return Err(AppError::conflict("用户名已存在"));
        }
    }
    let hash = hash_password(&req.password)?;
    repo::update_credentials(pool, user_id, &username, &hash).await?;
    Ok(OkResponse {
        ok: true,
        username: Some(username),
    })
}

pub async fn list_users(pool: &PgPool) -> Result<UsersResponse, AppError> {
    let users = repo::list_users(pool).await?.into_iter().map(to_dto).collect();
    let roles = repo::list_roles(pool)
        .await?
        .into_iter()
        .map(|r| RoleDto {
            name: r.name,
            label: r.label,
            permissions: r.permissions,
        })
        .collect();
    Ok(UsersResponse { users, roles })
}

pub async fn create_user(
    pool: &PgPool,
    req: CreateUserRequest,
) -> Result<MessageUserResponse, AppError> {
    let username = validate_username(&req.username)?;
    validate_password(&req.password)?;
    if repo::find_user_by_username(pool, &username).await?.is_some() {
        return Err(AppError::conflict("用户名已存在"));
    }
    let roles = if req.roles.is_empty() {
        vec!["viewer".to_string()]
    } else {
        validate_roles(pool, &req.roles).await?
    };
    let hash = hash_password(&req.password)?;
    let display_name = req
        .display_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let id = repo::create_user(pool, &username, &hash, display_name, &roles).await?;
    let user = repo::find_user_with_roles(pool, id)
        .await?
        .map(to_dto)
        .ok_or_else(|| AppError::internal("创建用户后读取失败"))?;
    Ok(MessageUserResponse {
        message: "账号已创建".to_string(),
        user,
    })
}

pub async fn update_user(
    pool: &PgPool,
    actor_id: i64,
    target_id: i64,
    req: UpdateUserRequest,
) -> Result<MessageUserResponse, AppError> {
    let target = repo::find_user_with_roles(pool, target_id)
        .await?
        .ok_or_else(|| AppError::not_found("账号不存在"))?;
    let new_active = req.is_active.unwrap_or(target.is_active);
    if target_id == actor_id && !new_active {
        return Err(AppError::bad_request("不能停用当前登录账号"));
    }
    let new_roles = match req.roles {
        Some(roles) => validate_roles(pool, &roles).await?,
        None => target.roles.clone(),
    };
    let was_active_admin = target.is_active && target.roles.iter().any(|r| r == "admin");
    let stays_active_admin = new_active && new_roles.iter().any(|r| r == "admin");
    if was_active_admin && !stays_active_admin {
        let others = repo::count_active_admins_excluding(pool, target_id).await?;
        if others == 0 {
            return Err(AppError::conflict("至少保留一个启用的管理员账号"));
        }
    }
    let new_password_hash = match req.password.as_deref() {
        Some(p) if !p.is_empty() => {
            validate_password(p)?;
            Some(hash_password(p)?)
        }
        _ => None,
    };
    let display_name = req
        .display_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| target.display_name.clone());
    repo::update_user(
        pool,
        target_id,
        display_name.as_deref(),
        new_active,
        new_password_hash.as_deref(),
        Some(&new_roles),
    )
    .await?;
    let user = repo::find_user_with_roles(pool, target_id)
        .await?
        .map(to_dto)
        .ok_or_else(|| AppError::internal("更新用户后读取失败"))?;
    Ok(MessageUserResponse {
        message: "账号已更新".to_string(),
        user,
    })
}

pub async fn delete_user(pool: &PgPool, actor_id: i64, target_id: i64) -> Result<MessageResponse, AppError> {
    if actor_id == target_id {
        return Err(AppError::bad_request("不能删除当前登录账号"));
    }
    let target = repo::find_user_with_roles(pool, target_id)
        .await?
        .ok_or_else(|| AppError::not_found("账号不存在"))?;
    if target.is_active && target.roles.iter().any(|r| r == "admin") {
        let others = repo::count_active_admins_excluding(pool, target_id).await?;
        if others == 0 {
            return Err(AppError::conflict("至少保留一个启用的管理员账号"));
        }
    }
    repo::delete_user(pool, target_id).await?;
    Ok(MessageResponse {
        message: "账号已删除".to_string(),
    })
}
