CREATE TABLE IF NOT EXISTS lg_outline_packs (
  id TEXT PRIMARY KEY, spec TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lg_outline_changes (
  token TEXT PRIMARY KEY, actor TEXT NOT NULL, payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','committed')),
  reviewer TEXT, reason TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS lg_outline_item_reviews (
  token TEXT NOT NULL REFERENCES lg_outline_changes(token),
  ref TEXT NOT NULL, id TEXT NOT NULL, module TEXT NOT NULL, item_key TEXT,
  decision TEXT NOT NULL CHECK(decision IN ('approved','rejected')),
  reason TEXT NOT NULL, PRIMARY KEY(token,ref)
);
CREATE TABLE IF NOT EXISTS lg_outline_revisions (
  id TEXT NOT NULL, module TEXT NOT NULL, revision INTEGER NOT NULL, section TEXT NOT NULL,
  token TEXT NOT NULL REFERENCES lg_outline_changes(token), item TEXT NOT NULL,
  PRIMARY KEY(id,module,revision)
);
CREATE TABLE IF NOT EXISTS lg_outline_heads (
  id TEXT NOT NULL, module TEXT NOT NULL, revision INTEGER NOT NULL,
  PRIMARY KEY(id,module), FOREIGN KEY(id,module,revision) REFERENCES lg_outline_revisions(id,module,revision)
);
CREATE INDEX IF NOT EXISTS lg_outline_section ON lg_outline_revisions(section,id,module,revision);

CREATE TABLE IF NOT EXISTS lg_outline_world_reviews (
  token TEXT PRIMARY KEY REFERENCES lg_outline_changes(token),
  voice TEXT NOT NULL CHECK(voice IN ('人物说法','传闻','叙述明示')),
  claim INTEGER NOT NULL CHECK(claim > 0),
  speaker INTEGER CHECK(speaker > 0),
  CHECK((voice='人物说法')=(speaker IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS lg_outline_plot_reviews (
  token TEXT PRIMARY KEY REFERENCES lg_outline_changes(token),
  focus TEXT NOT NULL CHECK(length(focus) BETWEEN 1 AND 80),
  stage TEXT NOT NULL CHECK(stage IN ('意图或指令','已发生','尚无定论')),
  claim INTEGER NOT NULL CHECK(claim > 0)
);

-- Reviewed antecedent of a specific report, never another current value.
-- The direct source and its book version belong to the approved item.
CREATE TABLE IF NOT EXISTS lg_outline_belief_origins (
  token TEXT NOT NULL, ref TEXT NOT NULL,
  document_id INTEGER NOT NULL, version_id INTEGER NOT NULL,
  paragraph INTEGER NOT NULL CHECK(paragraph>0), reported INTEGER NOT NULL CHECK(reported>paragraph),
  quote TEXT NOT NULL CHECK(length(quote) BETWEEN 1 AND 300),
  PRIMARY KEY(token,ref,paragraph,quote),
  FOREIGN KEY(token,ref) REFERENCES lg_outline_item_reviews(token,ref)
);
