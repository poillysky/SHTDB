-- 记录导出包发布到 GitHub Release 的结果
ALTER TABLE export_runs ADD COLUMN IF NOT EXISTS release_tag TEXT;
ALTER TABLE export_runs ADD COLUMN IF NOT EXISTS release_url TEXT;
ALTER TABLE export_runs ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
