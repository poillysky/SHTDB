# SHTDB

SHTDB 是面向资源库的采集、整理与资源包发布系统：把多来源资源清洗、去重后写入本地 PostgreSQL，再导出为与 avdb 兼容的加密 zip 资源包，通过 GitHub Releases 发布给其他项目使用。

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

## 目录

- `public/`：仓库展示资源
- `docker-compose.yml` / `all-docker-compose.yml`：部署示例
- `.github/workflows/`：发布与同步工作流（后续接入）

## 部署示例

```bash
docker compose up -d
```

默认使用本地 PostgreSQL，数据目录挂载到 `./data`，导出包目录挂载到 `./data/exports`。
