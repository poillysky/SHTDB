# SHTDB

SHTDB 是面向资源库的采集、整理与资源包发布系统：把多来源资源清洗、去重后写入本地 PostgreSQL，再导出为与 avdb 兼容的加密 zip 资源包，通过 GitHub Releases 发布给其他项目使用。

## 目录结构

```
backend/                 Rust 后端（axum + sqlx）
  migrations/            数据库迁移（用户/会话、资源表与导出视图）
  src/auth/              认证、用户与角色管理
  src/export.rs          avdb 兼容资源包导出（CSV + sidecar + 加密 zip）
web/                     Next.js PWA 前端
  src/features/          资源库 / 采集来源 / 日志 / 系统设置
  src/shell/             底部 Tab 壳层与路由
  src/lib/api/           分域 API 客户端与契约类型
public/                  仓库展示资源
docker-compose.yml       部署示例
all-docker-compose.yml   单机部署示例
.github/workflows/       发布与同步工作流
```

## 本地开发

### 后端

```bash
cd backend
cp .env.example .env      # 按需修改 DATABASE_URL / BIND_ADDR / EXPORT_DIR
cargo run
```

默认监听 `0.0.0.0:18081`，启动时自动执行 `backend/migrations/` 下的迁移。

主要接口：

- 认证：`/api/auth/status`、`/api/auth/setup`、`/api/auth/login`、`/api/auth/logout`、`/api/auth/credentials`
- 用户管理：`/api/auth/users`
- 资源包导出：`POST /api/export/run`、`GET /api/export/runs`
- 其余业务接口当前为占位实现

### 前端

```bash
cd web
npm install
npm run dev
```

默认端口 `5174`，`/api` 通过 Next.js 代理到 `http://127.0.0.1:18081`。

## 资源包

发布到本仓库 GitHub Releases 的资产命名与 avdb 保持一致：

- 全量包：`All_<站点>_<条数>_<时间>.zip`
- 近 30 天增量包：`30D_<站点>_<时间>.zip`

包结构：

```
<base>.zip
  └─ avdb 兼容加密层（AES-256-GCM / PBKDF2-HMAC-SHA256）
       └─ 内层 zip
            ├─ <base>.csv              # 与 avdb article 导出列一致的资源 CSV
            ├─ shtdb-extras.jsonl      # 扩展字段：解压密码、描述、多链接明细等
            └─ shtdb-manifest.json     # 包元信息
```

## 一键发布到 GitHub Release

后端配置（`backend/.env`）：

```bash
GITHUB_TOKEN=<有 repo 写权限的 GitHub Token>
GITHUB_REPO=poillysky/SHTDB
```

发布方式：

- 前端：系统设置 → 数据与备份 → 资源包导出，选择是否同时发布后点击导出
- 接口：`POST /api/export/run`，body `{"scope":"sehuatang","mode":"full","publish":true}`
- 补发：`POST /api/export/runs/{id}/publish`

导出完成后会创建同名 tag 的 Release 并上传 zip 资产。

## 部署示例

```bash
docker compose up -d
```

默认使用本地 PostgreSQL，数据目录挂载到 `./data`，导出包目录挂载到 `./data/exports`。
