use chrono::{DateTime, Utc};
use sqlx::{FromRow, PgPool};

#[derive(Debug, FromRow)]
pub struct UserRow {
    pub id: i64,
    pub password_hash: String,
    pub is_active: bool,
}

#[derive(Debug, FromRow)]
pub struct UserWithRolesRow {
    pub id: i64,
    pub username: String,
    pub display_name: Option<String>,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub last_login_at: Option<DateTime<Utc>>,
    pub roles: Vec<String>,
}

#[derive(Debug, FromRow)]
pub struct RoleRow {
    pub name: String,
    pub label: String,
    pub permissions: Vec<String>,
}

#[derive(Debug, FromRow)]
pub struct SessionUserRow {
    pub id: i64,
    pub username: String,
}

pub async fn has_any_user(pool: &PgPool) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM auth_users)")
        .fetch_one(pool)
        .await
}

pub async fn count_active_sessions(pool: &PgPool) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar("SELECT COUNT(*) FROM auth_sessions WHERE expires_at > now()")
        .fetch_one(pool)
        .await
}

pub async fn find_user_by_username(
    pool: &PgPool,
    username: &str,
) -> Result<Option<UserRow>, sqlx::Error> {
    sqlx::query_as::<_, UserRow>(
        "SELECT id, password_hash, is_active \
         FROM auth_users WHERE username = $1",
    )
    .bind(username)
    .fetch_optional(pool)
    .await
}

pub async fn list_roles(pool: &PgPool) -> Result<Vec<RoleRow>, sqlx::Error> {
    sqlx::query_as::<_, RoleRow>("SELECT name, label, permissions FROM auth_roles ORDER BY id")
        .fetch_all(pool)
        .await
}

pub async fn list_users(pool: &PgPool) -> Result<Vec<UserWithRolesRow>, sqlx::Error> {
    sqlx::query_as::<_, UserWithRolesRow>(
        "SELECT u.id, u.username, u.display_name, u.is_active, u.created_at, u.last_login_at, \
                COALESCE(array_agg(r.name ORDER BY r.name) FILTER (WHERE r.name IS NOT NULL), ARRAY[]::text[]) AS roles \
         FROM auth_users u \
         LEFT JOIN auth_user_roles ur ON ur.user_id = u.id \
         LEFT JOIN auth_roles r ON r.id = ur.role_id \
         GROUP BY u.id \
         ORDER BY u.id",
    )
    .fetch_all(pool)
    .await
}

pub async fn find_user_with_roles(
    pool: &PgPool,
    id: i64,
) -> Result<Option<UserWithRolesRow>, sqlx::Error> {
    sqlx::query_as::<_, UserWithRolesRow>(
        "SELECT u.id, u.username, u.display_name, u.is_active, u.created_at, u.last_login_at, \
                COALESCE(array_agg(r.name ORDER BY r.name) FILTER (WHERE r.name IS NOT NULL), ARRAY[]::text[]) AS roles \
         FROM auth_users u \
         LEFT JOIN auth_user_roles ur ON ur.user_id = u.id \
         LEFT JOIN auth_roles r ON r.id = ur.role_id \
         WHERE u.id = $1 \
         GROUP BY u.id",
    )
    .bind(id)
    .fetch_optional(pool)
    .await
}

async fn insert_roles(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: i64,
    roles: &[String],
) -> Result<(), sqlx::Error> {
    for role in roles {
        let role_id: Option<i32> =
            sqlx::query_scalar("SELECT id FROM auth_roles WHERE name = $1")
                .bind(role)
                .fetch_optional(&mut **tx)
                .await?;
        if let Some(role_id) = role_id {
            sqlx::query(
                "INSERT INTO auth_user_roles (user_id, role_id) VALUES ($1, $2) \
                 ON CONFLICT DO NOTHING",
            )
            .bind(user_id)
            .bind(role_id)
            .execute(&mut **tx)
            .await?;
        }
    }
    Ok(())
}

pub async fn create_user(
    pool: &PgPool,
    username: &str,
    password_hash: &str,
    display_name: Option<&str>,
    roles: &[String],
) -> Result<i64, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO auth_users (username, password_hash, display_name) \
         VALUES ($1, $2, $3) RETURNING id",
    )
    .bind(username)
    .bind(password_hash)
    .bind(display_name)
    .fetch_one(&mut *tx)
    .await?;
    insert_roles(&mut tx, id, roles).await?;
    tx.commit().await?;
    Ok(id)
}

pub async fn update_user(
    pool: &PgPool,
    id: i64,
    display_name: Option<&str>,
    is_active: bool,
    password_hash: Option<&str>,
    roles: Option<&[String]>,
) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    if let Some(hash) = password_hash {
        sqlx::query(
            "UPDATE auth_users SET display_name = $2, is_active = $3, password_hash = $4 WHERE id = $1",
        )
        .bind(id)
        .bind(display_name)
        .bind(is_active)
        .bind(hash)
        .execute(&mut *tx)
        .await?;
    } else {
        sqlx::query("UPDATE auth_users SET display_name = $2, is_active = $3 WHERE id = $1")
            .bind(id)
            .bind(display_name)
            .bind(is_active)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(roles) = roles {
        sqlx::query("DELETE FROM auth_user_roles WHERE user_id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        insert_roles(&mut tx, id, roles).await?;
    }
    tx.commit().await?;
    Ok(())
}

pub async fn delete_user(pool: &PgPool, id: i64) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM auth_users WHERE id = $1")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn insert_session(
    pool: &PgPool,
    user_id: i64,
    token_hash: &str,
    expires_at: DateTime<Utc>,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO auth_sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)",
    )
    .bind(user_id)
    .bind(token_hash)
    .bind(expires_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn update_last_login(pool: &PgPool, user_id: i64) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE auth_users SET last_login_at = now() WHERE id = $1")
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn session_user(
    pool: &PgPool,
    token_hash: &str,
) -> Result<Option<SessionUserRow>, sqlx::Error> {
    let row = sqlx::query_as::<_, SessionUserRow>(
        "SELECT u.id, u.username \
         FROM auth_sessions s \
         JOIN auth_users u ON u.id = s.user_id \
         WHERE s.token_hash = $1 AND s.expires_at > now() AND u.is_active \
         LIMIT 1",
    )
    .bind(token_hash)
    .fetch_optional(pool)
    .await?;
    if row.is_some() {
        let _ = sqlx::query("UPDATE auth_sessions SET last_seen_at = now() WHERE token_hash = $1")
            .bind(token_hash)
            .execute(pool)
            .await;
    }
    Ok(row)
}

pub async fn roles_for_user(pool: &PgPool, user_id: i64) -> Result<Vec<String>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT r.name FROM auth_user_roles ur \
         JOIN auth_roles r ON r.id = ur.role_id \
         WHERE ur.user_id = $1 ORDER BY r.name",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
}

pub async fn delete_session(pool: &PgPool, token_hash: &str) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM auth_sessions WHERE token_hash = $1")
        .bind(token_hash)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn update_credentials(
    pool: &PgPool,
    user_id: i64,
    username: &str,
    password_hash: &str,
) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("UPDATE auth_users SET username = $2, password_hash = $3 WHERE id = $1")
        .bind(user_id)
        .bind(username)
        .bind(password_hash)
        .execute(&mut *tx)
        .await?;
    // 凭据变更后旧会话全部失效
    sqlx::query("DELETE FROM auth_sessions WHERE user_id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

pub async fn count_active_admins_excluding(
    pool: &PgPool,
    exclude_id: i64,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT COUNT(DISTINCT u.id) \
         FROM auth_users u \
         JOIN auth_user_roles ur ON ur.user_id = u.id \
         JOIN auth_roles r ON r.id = ur.role_id \
         WHERE r.name = 'admin' AND u.is_active AND u.id <> $1",
    )
    .bind(exclude_id)
    .fetch_one(pool)
    .await
}
