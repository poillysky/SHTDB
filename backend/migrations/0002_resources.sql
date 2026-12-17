-- 资源主表：对齐 avdb article 字段名；扩展列保留旧项目信息
CREATE TABLE IF NOT EXISTS article (
  -- ===== 与 avdb article 同名同义 =====
  tid                     BIGINT PRIMARY KEY,
  number                  TEXT,
  title                   VARCHAR(255) NOT NULL,
  publish_date            DATE,
  magnet                  TEXT NOT NULL,
  telegram_resource_group VARCHAR(64),
  telegram_message_date   TIMESTAMPTZ,
  preview_images          TEXT,
  original_images         TEXT,
  detail_url              VARCHAR(255),
  size                    INTEGER,
  size_bytes              BIGINT,
  section                 VARCHAR(255) NOT NULL,
  category                VARCHAR(255),
  website                 VARCHAR(32),
  rejected                BOOLEAN NOT NULL DEFAULT false,
  resource_tags           JSONB NOT NULL DEFAULT '[]'::jsonb,
  create_time             TIMESTAMPTZ NOT NULL DEFAULT now(),
  update_time             TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- ===== SHTDB 扩展字段（保留，不进 avdb 主 CSV）=====
  description             TEXT,
  extract_password        TEXT,
  import_outcome          TEXT,
  forum_id                TEXT,
  board_fid               TEXT,
  board_name              TEXT,
  download_hash           VARCHAR(48)
);

CREATE INDEX IF NOT EXISTS idx_article_website_section ON article (website, section);
CREATE INDEX IF NOT EXISTS idx_article_publish_date ON article (publish_date DESC);
CREATE INDEX IF NOT EXISTS idx_article_update_time ON article (update_time DESC);
CREATE INDEX IF NOT EXISTS idx_article_create_time ON article (create_time DESC);
CREATE INDEX IF NOT EXISTS idx_article_number ON article (number);
CREATE INDEX IF NOT EXISTS idx_article_rejected ON article (rejected) WHERE rejected;

-- 多链接明细：旧项目多资源能力的结构化保留
CREATE TABLE IF NOT EXISTS article_links (
  id             BIGSERIAL PRIMARY KEY,
  tid            BIGINT NOT NULL REFERENCES article(tid) ON DELETE CASCADE,
  hash           TEXT NOT NULL,
  link_kind      TEXT NOT NULL CHECK (link_kind IN ('ed2k', 'magnet', '115share')),
  link           TEXT NOT NULL,
  filename       TEXT,
  size_bytes     BIGINT,
  extension      TEXT,
  preview_images TEXT,
  is_primary     BOOLEAN NOT NULL DEFAULT false,
  ordinal        INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tid, link)
);

CREATE INDEX IF NOT EXISTS idx_article_links_hash ON article_links (hash);
CREATE INDEX IF NOT EXISTS idx_article_links_tid ON article_links (tid, is_primary DESC, ordinal ASC);

-- 来源与溯源
CREATE TABLE IF NOT EXISTS sources (
  id          SERIAL PRIMARY KEY,
  key         TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('web', 'telegram', 'upload')),
  url         TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO sources (key, name, source_type) VALUES
  ('upload:manual', '手动上传', 'upload'),
  ('web:crawler', '网站爬虫', 'web')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS article_sources (
  id          BIGSERIAL PRIMARY KEY,
  tid         BIGINT NOT NULL REFERENCES article(tid) ON DELETE CASCADE,
  source_id   INT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  source_url  TEXT,
  forum_id    TEXT,
  board_fid   TEXT,
  board_name  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_article_sources_unique
  ON article_sources (tid, source_id, COALESCE(source_url, ''));

-- update_time 自动维护；显式改 update_time 时保留外部值
CREATE OR REPLACE FUNCTION touch_update_time() RETURNS trigger AS $$
BEGIN
  IF NEW.update_time IS NOT DISTINCT FROM OLD.update_time THEN
    NEW.update_time = now();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_article_touch ON article;
CREATE TRIGGER trg_article_touch
  BEFORE UPDATE ON article
  FOR EACH ROW EXECUTE FUNCTION touch_update_time();

DROP TRIGGER IF EXISTS trg_article_links_touch ON article_links;
CREATE TRIGGER trg_article_links_touch
  BEFORE UPDATE ON article_links
  FOR EACH ROW EXECUTE FUNCTION touch_update_time();

-- 导出视图：列顺序与 avdb article 导出列一致
CREATE OR REPLACE VIEW article_export_view AS
SELECT
  tid,
  number,
  title,
  publish_date,
  magnet,
  telegram_resource_group,
  telegram_message_date,
  preview_images,
  original_images,
  detail_url,
  size,
  size_bytes,
  section,
  category,
  website,
  rejected,
  resource_tags,
  create_time,
  update_time
FROM article;

-- 导出记录
CREATE TABLE IF NOT EXISTS export_runs (
  id          BIGSERIAL PRIMARY KEY,
  scope       TEXT NOT NULL,
  mode        TEXT NOT NULL,
  base_name   TEXT NOT NULL,
  row_count   INTEGER NOT NULL DEFAULT 0,
  bytes       BIGINT NOT NULL DEFAULT 0,
  sha256      TEXT,
  status      TEXT NOT NULL DEFAULT 'pending',
  error       TEXT,
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_export_runs_started ON export_runs (started_at DESC);
