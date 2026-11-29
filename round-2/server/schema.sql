PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS journalist (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT 'Local journalist',
  personalization INTEGER NOT NULL DEFAULT 0,
  cloud_reasoning INTEGER NOT NULL DEFAULT 0,
  language TEXT NOT NULL DEFAULT 'en-IN'
);
INSERT OR IGNORE INTO journalist(id) VALUES (1);

CREATE TABLE IF NOT EXISTS preferences (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  observations INTEGER NOT NULL,
  approved INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS investigations (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL DEFAULT 1 REFERENCES journalist(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recordings (
  id TEXT PRIMARY KEY,
  investigation_id TEXT NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  audio_file TEXT,
  mime TEXT,
  duration REAL,
  status TEXT NOT NULL,
  consent_at TEXT,
  error TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS interviewees (
  id TEXT PRIMARY KEY,
  investigation_id TEXT NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  relationship TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  confidential INTEGER NOT NULL DEFAULT 0,
  UNIQUE(recording_id, label)
);
CREATE TABLE IF NOT EXISTS segments (
  id TEXT PRIMARY KEY,
  recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
  interviewee_id TEXT NOT NULL REFERENCES interviewees(id) ON DELETE CASCADE,
  start REAL,
  end REAL,
  original TEXT NOT NULL,
  correction TEXT,
  language TEXT NOT NULL,
  translation TEXT,
  review INTEGER NOT NULL,
  origin TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  investigation_id TEXT NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('document', 'observation')),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY,
  investigation_id TEXT NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  segment_id TEXT REFERENCES segments(id) ON DELETE CASCADE,
  document_id TEXT REFERENCES documents(id) ON DELETE CASCADE,
  origin TEXT NOT NULL,
  content TEXT NOT NULL,
  quotation TEXT NOT NULL,
  context TEXT NOT NULL,
  verification TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  CHECK ((segment_id IS NULL) <> (document_id IS NULL))
);
CREATE TABLE IF NOT EXISTS discrepancies (
  id TEXT PRIMARY KEY,
  investigation_id TEXT NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  left_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  right_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  classification TEXT NOT NULL,
  reason TEXT NOT NULL,
  question TEXT NOT NULL,
  explanation_ids TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open',
  resolution TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  investigation_id TEXT NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  discrepancy_id TEXT REFERENCES discrepancies(id) ON DELETE CASCADE,
  related_ids TEXT NOT NULL DEFAULT '[]',
  priority INTEGER NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  investigation_id TEXT NOT NULL UNIQUE REFERENCES investigations(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'draft',
  current_version INTEGER NOT NULL DEFAULT 0,
  approved_at TEXT
);
CREATE TABLE IF NOT EXISTS article_versions (
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  headline TEXT NOT NULL,
  instruction TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  parent INTEGER,
  created_at TEXT NOT NULL,
  PRIMARY KEY(article_id, version)
);
CREATE TABLE IF NOT EXISTS article_blocks (
  article_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL,
  content TEXT NOT NULL,
  evidence_ids TEXT NOT NULL,
  PRIMARY KEY(article_id, version, position),
  FOREIGN KEY(article_id, version) REFERENCES article_versions(article_id, version) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS editorial_feedback (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  action TEXT NOT NULL,
  value TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(article_id, version, action)
);
CREATE TABLE IF NOT EXISTS consent_records (
  id TEXT PRIMARY KEY,
  investigation_id TEXT REFERENCES investigations(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  decision INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rec_case ON recordings(investigation_id);
CREATE INDEX IF NOT EXISTS idx_seg_rec ON segments(recording_id);
CREATE INDEX IF NOT EXISTS idx_claim_case ON claims(investigation_id, active);
CREATE INDEX IF NOT EXISTS idx_question_case ON questions(investigation_id, active);
