-- 站点设置与备份配置（对齐旧项目 collector_settings 键值存储）
CREATE TABLE IF NOT EXISTS collector_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
