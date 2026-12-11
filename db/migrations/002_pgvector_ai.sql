-- RouteSphere AI-Ready Data Model (Assessment 03 AI Extension)
-- Supports tenant- and role-aware grounded retrieval with pgvector

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS ai_knowledge_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id TEXT NOT NULL DEFAULT 'tenant-alpha',
  source_type TEXT NOT NULL CHECK (source_type IN ('SHIPMENT_NOTE', 'ROUTE_POLICY', 'MAINTENANCE_LOG', 'INCIDENT_RCA', 'SOP')),
  source_ref TEXT NOT NULL,
  allowed_roles TEXT[] NOT NULL DEFAULT ARRAY['dispatcher', 'fleet_administrator'],
  content_hash TEXT NOT NULL,
  retention_until TIMESTAMPTZ,
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, source_type, source_ref)
);

CREATE TABLE IF NOT EXISTS ai_document_chunks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  document_id UUID NOT NULL REFERENCES ai_knowledge_documents(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL,
  chunk_index INT NOT NULL,
  chunk_text TEXT NOT NULL,
  embedding_version TEXT NOT NULL DEFAULT 'hash-embed-v1',
  embedding vector(64) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (document_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS ai_request_audit (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  correlation_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  user_id UUID,
  user_role TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  model_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'DEGRADED', 'BLOCKED', 'ERROR')),
  latency_ms INT NOT NULL,
  token_count INT NOT NULL DEFAULT 0,
  human_approval_required BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_chunks_tenant ON ai_document_chunks(tenant_id);
CREATE INDEX IF NOT EXISTS idx_ai_docs_active ON ai_knowledge_documents(tenant_id, is_revoked);
