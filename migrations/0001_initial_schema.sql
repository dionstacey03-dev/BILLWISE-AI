-- BILLWISE AI: initial Neon PostgreSQL schema.
-- Firebase Authentication remains the identity provider; Firebase UIDs are stored as text.
-- Apply only to the BILLWISE AI Neon project, never to a shared database.

BEGIN;

CREATE TABLE IF NOT EXISTS user_profiles (
  firebase_uid text PRIMARY KEY,
  email text NOT NULL,
  display_name text NOT NULL DEFAULT '',
  avatar_url text,
  timezone text NOT NULL DEFAULT 'Asia/Colombo',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspaces (
  id text PRIMARY KEY,
  owner_uid text NOT NULL REFERENCES user_profiles(firebase_uid),
  name varchar(120) NOT NULL,
  mode text NOT NULL CHECK (mode IN ('business', 'individual')),
  plan_name text NOT NULL DEFAULT 'Growth' CHECK (plan_name IN ('Starter', 'Growth', 'Enterprise')),
  plan_price_label varchar(60) NOT NULL DEFAULT '',
  monthly_docs_limit integer NOT NULL DEFAULT 500 CHECK (monthly_docs_limit > 0),
  exchange_rate_usd_to_lkr numeric(14, 6) NOT NULL DEFAULT 300 CHECK (exchange_rate_usd_to_lkr > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  firebase_uid text NOT NULL REFERENCES user_profiles(firebase_uid) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('Owner', 'Admin', 'Accountant', 'Member', 'Viewer')),
  display_name varchar(120) NOT NULL DEFAULT '',
  email varchar(254) NOT NULL,
  avatar_url text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'revoked')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, firebase_uid)
);
CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON workspace_members(firebase_uid, updated_at DESC);

CREATE TABLE IF NOT EXISTS workspace_invitations (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  invited_email varchar(254) NOT NULL,
  role text NOT NULL CHECK (role IN ('Admin', 'Accountant', 'Member', 'Viewer')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  invited_by_uid text NOT NULL REFERENCES user_profiles(firebase_uid),
  expires_at timestamptz NOT NULL,
  accepted_by_uid text REFERENCES user_profiles(firebase_uid),
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_invitations_workspace_status ON workspace_invitations(workspace_id, status);

CREATE TABLE IF NOT EXISTS vendors (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by_uid text NOT NULL REFERENCES user_profiles(firebase_uid),
  name varchar(160) NOT NULL,
  email varchar(254) NOT NULL DEFAULT '',
  phone varchar(40) NOT NULL DEFAULT '',
  address varchar(400) NOT NULL DEFAULT '',
  tax_id varchar(80) NOT NULL DEFAULT '',
  default_category varchar(80) NOT NULL DEFAULT 'Other',
  country varchar(80) NOT NULL DEFAULT '',
  accent_color char(7) NOT NULL DEFAULT '#635BFF',
  website varchar(300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id)
);
CREATE INDEX IF NOT EXISTS idx_vendors_workspace_name ON vendors(workspace_id, lower(name));

CREATE TABLE IF NOT EXISTS financial_documents (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by_uid text NOT NULL REFERENCES user_profiles(firebase_uid),
  file_name varchar(260) NOT NULL,
  file_size_bytes bigint NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  mime_type varchar(100) NOT NULL DEFAULT 'application/octet-stream',
  document_type text NOT NULL CHECK (document_type IN ('invoice', 'receipt')),
  classification text,
  document_hash varchar(128),
  vendor_id text,
  vendor_name varchar(200) NOT NULL DEFAULT '',
  vendor_address varchar(500) NOT NULL DEFAULT '',
  tax_id varchar(80) NOT NULL DEFAULT '',
  invoice_number varchar(120) NOT NULL DEFAULT '',
  invoice_date date,
  due_date date,
  currency char(3) NOT NULL CHECK (currency IN ('LKR', 'USD')),
  subtotal numeric(18, 2) NOT NULL DEFAULT 0,
  tax numeric(18, 2) NOT NULL DEFAULT 0,
  discount numeric(18, 2) NOT NULL DEFAULT 0,
  service_charge numeric(18, 2),
  shipping_cost numeric(18, 2),
  total_amount numeric(18, 2) NOT NULL DEFAULT 0,
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('paid', 'unpaid', 'partially_paid', 'overdue')),
  payment_method varchar(40) NOT NULL DEFAULT 'Bank Transfer',
  expense_category varchar(80) NOT NULL DEFAULT 'Other',
  category_confirmed boolean NOT NULL DEFAULT false,
  suggested_category varchar(80),
  suggested_category_confidence numeric(5, 2),
  suggested_category_reason text,
  processing_status text NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('processed', 'pending', 'failed')),
  verified boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  rejected boolean NOT NULL DEFAULT false,
  extraction_source text NOT NULL DEFAULT 'manual' CHECK (extraction_source IN ('mock_demo', 'manual', 'gemini_api')),
  extraction_model varchar(120),
  extracted_at timestamptz,
  confidence_overall numeric(5, 2) NOT NULL DEFAULT 0 CHECK (confidence_overall BETWEEN 0 AND 100),
  field_confidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  missing_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  preview_url text,
  notes text,
  error_message text,
  unsupported_reason text,
  structured_extraction jsonb,
  validation_report jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, vendor_id) REFERENCES vendors(workspace_id, id) ON DELETE SET NULL (vendor_id)
);
CREATE INDEX IF NOT EXISTS idx_documents_workspace_date ON financial_documents(workspace_id, invoice_date DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_documents_workspace_status ON financial_documents(workspace_id, processing_status, payment_status);
CREATE INDEX IF NOT EXISTS idx_documents_workspace_vendor ON financial_documents(workspace_id, vendor_id);
CREATE INDEX IF NOT EXISTS idx_documents_workspace_hash ON financial_documents(workspace_id, document_hash) WHERE document_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS document_line_items (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  document_id text NOT NULL,
  description varchar(500) NOT NULL DEFAULT '',
  quantity numeric(18, 4) NOT NULL DEFAULT 1,
  unit_price numeric(18, 2) NOT NULL DEFAULT 0,
  tax numeric(18, 2) NOT NULL DEFAULT 0,
  discount numeric(18, 2),
  total numeric(18, 2) NOT NULL DEFAULT 0,
  sort_order integer NOT NULL DEFAULT 0,
  FOREIGN KEY (workspace_id, document_id) REFERENCES financial_documents(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_line_items_document ON document_line_items(workspace_id, document_id, sort_order);

CREATE TABLE IF NOT EXISTS document_extraction_history (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  document_id text NOT NULL,
  source text NOT NULL,
  model varchar(120),
  confidence_overall numeric(5, 2),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, document_id) REFERENCES financial_documents(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_extraction_history_document ON document_extraction_history(workspace_id, document_id, created_at DESC);

CREATE TABLE IF NOT EXISTS activity_events (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title varchar(200) NOT NULL,
  description text NOT NULL DEFAULT '',
  event_type text NOT NULL CHECK (event_type IN ('upload', 'processed', 'verified', 'payment', 'export', 'error')),
  document_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, document_id) REFERENCES financial_documents(workspace_id, id) ON DELETE SET NULL (document_id)
);
CREATE INDEX IF NOT EXISTS idx_activity_workspace_created ON activity_events(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  firebase_uid text NOT NULL REFERENCES user_profiles(firebase_uid) ON DELETE CASCADE,
  title varchar(200) NOT NULL,
  message text NOT NULL,
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'danger', 'success')),
  route varchar(40),
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(workspace_id, firebase_uid, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_uid text NOT NULL REFERENCES user_profiles(firebase_uid),
  actor_email varchar(254),
  actor_role text NOT NULL CHECK (actor_role IN ('Owner', 'Admin', 'Accountant', 'Member', 'Viewer')),
  action varchar(80) NOT NULL,
  target_type varchar(80),
  target_id varchar(128),
  summary varchar(1000) NOT NULL,
  safe_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_workspace_created ON audit_logs(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
  workspace_id text PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by_uid text REFERENCES user_profiles(firebase_uid),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
