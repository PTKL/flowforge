-- Idempotent schema: safe to run on every boot.

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workflows (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  graph         JSONB NOT NULL DEFAULT '{"nodes":[],"edges":[]}',
  active        BOOLEAN NOT NULL DEFAULT false,
  webhook_token TEXT UNIQUE NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workflows_user_idx ON workflows (user_id, updated_at DESC);

-- A run keeps its own copy of the graph, so editing a workflow never changes runs already in flight.
CREATE TABLE IF NOT EXISTS runs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id  UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'running',  -- running | success | failed
  trigger_type TEXT NOT NULL,                     -- webhook | schedule | manual
  graph        JSONB NOT NULL,
  error        TEXT,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS runs_workflow_idx ON runs (workflow_id, started_at DESC);

-- One row per node per run. UNIQUE(run_id, node_id) is what makes step scheduling idempotent.
CREATE TABLE IF NOT EXISTS steps (
  id            BIGSERIAL PRIMARY KEY,
  run_id        UUID NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  node_id       TEXT NOT NULL,
  node_type     TEXT NOT NULL,
  status        TEXT NOT NULL,  -- queued | waiting | running | retrying | success | failed | skipped
  attempts      INT NOT NULL DEFAULT 0,
  output        JSONB,
  branch        TEXT,
  error         TEXT,
  scheduled_for TIMESTAMPTZ,
  started_at    TIMESTAMPTZ,
  finished_at   TIMESTAMPTZ,
  UNIQUE (run_id, node_id)
);
