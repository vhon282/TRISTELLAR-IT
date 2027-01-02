-- ============================================================================
-- TRISTELLAR IT DEPT. CMMS — Complete Supabase PostgreSQL Schema
-- Paste and execute this script in the Supabase SQL Editor.
-- Row Level Security (RLS) is ENABLED on all tables; operator access requires
-- a valid Supabase Auth session (keep public email sign-ups DISABLED).
-- ============================================================================

-- 1. ASSET REGISTRY
CREATE TABLE IF NOT EXISTS public.assets (
  id TEXT PRIMARY KEY,
  equipment_name TEXT NOT NULL,
  asset_code TEXT NOT NULL,
  serial_number TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  specification TEXT NOT NULL DEFAULT '',
  branch_location TEXT NOT NULL,
  assigned_to TEXT NOT NULL DEFAULT '',
  condition TEXT NOT NULL CHECK (condition IN ('GOOD', 'FAIR', 'POOR', 'BAD')),
  operational_status TEXT NOT NULL CHECK (
    operational_status IN ('OPERATIONAL', 'DEGRADED', 'DOWN', 'MAINTENANCE', 'RETIRED')
  ),
  last_maintenance_date TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assets_code ON public.assets (asset_code);
CREATE INDEX IF NOT EXISTS idx_assets_branch ON public.assets (branch_location);

-- 2. COMPUTER SET BUNDLES (QR & BARCODE ISSUED SETS)
CREATE TABLE IF NOT EXISTS public.asset_bundles (
  id TEXT PRIMARY KEY,
  bundle_code TEXT NOT NULL,
  bundle_name TEXT NOT NULL,
  assignee_name TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT '',
  branch_location TEXT NOT NULL,
  issued_date TEXT NOT NULL DEFAULT '',
  registry_assets JSONB NOT NULL DEFAULT '[]'::jsonb,
  accessories JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_asset_bundles_code ON public.asset_bundles (bundle_code);
CREATE INDEX IF NOT EXISTS idx_asset_bundles_assignee ON public.asset_bundles (assignee_name);

-- 3. PREVENTIVE MAINTENANCE TASKS & CHECKLISTS
CREATE TABLE IF NOT EXISTS public.maintenance_tasks (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL,
  asset_code TEXT NOT NULL,
  equipment_name TEXT NOT NULL,
  branch_location TEXT NOT NULL,
  seq_number TEXT NOT NULL DEFAULT '',
  form_code TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  incharge TEXT NOT NULL DEFAULT '',
  position TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  quarter TEXT NOT NULL CHECK (quarter IN ('Q1', 'Q2', 'Q3', 'Q4')),
  year INTEGER NOT NULL,
  technician TEXT NOT NULL,
  scheduled_date TEXT NOT NULL DEFAULT '',
  actual_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('Done', 'Pending')),
  checklist_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  remarks TEXT NOT NULL DEFAULT '',
  result_condition TEXT NOT NULL CHECK (result_condition IN ('GOOD', 'FAIR', 'POOR', 'BAD')),
  set_asset_status_to TEXT NOT NULL CHECK (
    set_asset_status_to IN ('OPERATIONAL', 'DEGRADED', 'DOWN', 'MAINTENANCE', 'RETIRED')
  ),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pm_tasks_year_quarter ON public.maintenance_tasks (year, quarter);
CREATE INDEX IF NOT EXISTS idx_pm_tasks_asset ON public.maintenance_tasks (asset_id);

-- 4. HELPDESK YEARLY SUMMARY REPORTS
CREATE TABLE IF NOT EXISTS public.helpdesk_reports (
  year INTEGER PRIMARY KEY,
  months JSONB NOT NULL DEFAULT '[]'::jsonb,
  personnels JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. HELPDESK TICKET LOGS
CREATE TABLE IF NOT EXISTS public.helpdesk_tickets (
  id TEXT PRIMARY KEY,
  ticket_no INTEGER NOT NULL,
  date TEXT NOT NULL DEFAULT '',
  branch_location TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  noted_by TEXT NOT NULL DEFAULT '',
  date_start TEXT NOT NULL DEFAULT '',
  date_finish TEXT NOT NULL DEFAULT '',
  attended_by TEXT NOT NULL DEFAULT '',
  details_of_narration TEXT NOT NULL DEFAULT '',
  solution TEXT NOT NULL DEFAULT '',
  classification TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  nature_of_work TEXT NOT NULL DEFAULT '',
  remarks TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  cost TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_helpdesk_tickets_no ON public.helpdesk_tickets (ticket_no);
CREATE INDEX IF NOT EXISTS idx_helpdesk_tickets_branch ON public.helpdesk_tickets (branch_location);

-- 6. SPARE PARTS REQUESTS
CREATE TABLE IF NOT EXISTS public.spare_parts (
  id TEXT PRIMARY KEY,
  item TEXT NOT NULL,
  type TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  request_quantity INTEGER NOT NULL DEFAULT 0,
  stock_left INTEGER NOT NULL DEFAULT 0,
  is_urgent BOOLEAN NOT NULL DEFAULT FALSE,
  from_jack BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. DISPOSAL & KEEP LOG
CREATE TABLE IF NOT EXISTS public.disposal_items (
  id TEXT PRIMARY KEY,
  model TEXT NOT NULL DEFAULT '',
  brand TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('For Disposal', 'Defective', 'Keep')),
  from_branch TEXT NOT NULL DEFAULT '',
  asset_tag TEXT NOT NULL DEFAULT '',
  turnover_date TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  equipment_type TEXT NOT NULL DEFAULT '',
  end_branch TEXT NOT NULL DEFAULT '',
  assorted_item TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL DEFAULT 1,
  area TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. IT COMMS DIRECTORY: ANYDESK
CREATE TABLE IF NOT EXISTS public.anydesk_entries (
  id TEXT PRIMARY KEY,
  anydesk_id TEXT NOT NULL,
  server_or_pc_name TEXT NOT NULL,
  branch_description TEXT NOT NULL DEFAULT '',
  category_status TEXT NOT NULL DEFAULT '',
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. IT COMMS DIRECTORY: CCTV CAMERAS
CREATE TABLE IF NOT EXISTS public.cctv_entries (
  id TEXT PRIMARY KEY,
  branch TEXT NOT NULL,
  camera_no TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  location_area TEXT NOT NULL DEFAULT '',
  status_notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. IT COMMS DIRECTORY: RADIOS
CREATE TABLE IF NOT EXISTS public.radio_entries (
  id TEXT PRIMARY KEY,
  personnel_or_unit TEXT NOT NULL,
  department_role TEXT NOT NULL,
  callsign TEXT NOT NULL,
  channel_no TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. IT COMMS DIRECTORY: WIFI AUTHORIZED DEVICES
CREATE TABLE IF NOT EXISTS public.wifi_authorized_devices (
  id TEXT PRIMARY KEY,
  employee_name TEXT NOT NULL,
  allowed_qty INTEGER NOT NULL DEFAULT 1,
  device_breakdown TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. IT COMMS DIRECTORY: WIFI VOUCHERS
CREATE TABLE IF NOT EXISTS public.wifi_vouchers (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL DEFAULT '',
  voucher_code TEXT NOT NULL,
  employee_name TEXT NOT NULL DEFAULT '',
  employee_number TEXT NOT NULL DEFAULT '',
  device_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Used', 'Available', 'Expired')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12B. PUBLIC RUIJIE WIFI VOUCHER REGISTRATION SUBMISSIONS
CREATE TABLE IF NOT EXISTS public.wifi_voucher_submissions (
  id TEXT PRIMARY KEY,
  voucher_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  employee_number TEXT NOT NULL DEFAULT '',
  user_group TEXT NOT NULL DEFAULT 'Employee' CHECK (user_group IN ('Employee', 'GUEST')),
  department TEXT NOT NULL DEFAULT '',
  branch_location TEXT NOT NULL DEFAULT '',
  device_type TEXT NOT NULL DEFAULT 'Company Laptop',
  alias TEXT NOT NULL DEFAULT '',
  phone_number TEXT NOT NULL DEFAULT '',
  mac_address TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. GOOGLE SHEETS QUICK LINKS
CREATE TABLE IF NOT EXISTS public.google_sheet_links (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  module_target TEXT NOT NULL CHECK (
    module_target IN ('helpdesk', 'maintenance', 'assets', 'comms', 'dashboard')
  ),
  description TEXT NOT NULL DEFAULT '',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. TEAM CHAT MESSAGES
CREATE TABLE IF NOT EXISTS public.team_chat_messages (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (
    channel IN ('general-it', 'branch-support', 'maintenance-ops', 'parts-procurement')
  ),
  sender TEXT NOT NULL,
  sender_role TEXT NOT NULL DEFAULT 'IT Support',
  content TEXT NOT NULL,
  asset_code TEXT,
  branch_location TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_team_chat_created ON public.team_chat_messages (created_at);

-- 15. SHARED IT NOTES
CREATE TABLE IF NOT EXISTS public.it_notes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN ('Handover', 'Runbook', 'Incident', 'Maintenance', 'Config')
  ),
  branch_location TEXT NOT NULL DEFAULT 'All Branches',
  asset_code TEXT,
  author TEXT NOT NULL,
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_it_notes_updated ON public.it_notes (updated_at DESC);

-- 16. LEGACY CMMS OPERATORS METADATA (DO NOT store plaintext passwords; use Supabase Auth)
CREATE TABLE IF NOT EXISTS public.cmms_users (
  username TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. CMMS APP SETTINGS & METADATA
CREATE TABLE IF NOT EXISTS public.cmms_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- SEED SYSTEM SETTINGS (operator accounts are managed in Supabase Auth only)
-- ============================================================================
INSERT INTO public.cmms_settings (key, value)
VALUES (
  'cmms_metadata',
  '{"version": 1, "department": "TRISTELLAR IT DEPT.", "defaultTheme": "light"}'::jsonb
)
ON CONFLICT (key) DO NOTHING;

-- ============================================================================
-- ENABLE ROW LEVEL SECURITY (RLS) & AUTHENTICATED OPERATOR POLICIES
-- ============================================================================
DO $$
DECLARE
  tbl TEXT;
  operator_tables TEXT[] := ARRAY[
    'assets',
    'asset_bundles',
    'maintenance_tasks',
    'helpdesk_reports',
    'helpdesk_tickets',
    'spare_parts',
    'disposal_items',
    'anydesk_entries',
    'cctv_entries',
    'radio_entries',
    'wifi_authorized_devices',
    'wifi_vouchers',
    'google_sheet_links',
    'team_chat_messages',
    'it_notes',
    'cmms_settings'
  ];
BEGIN
  FOREACH tbl IN ARRAY operator_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Authenticated operators full access" ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY "Authenticated operators full access" ON public.%I FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL)',
      tbl
    );
  END LOOP;
END $$;

-- Public Wi-Fi voucher intake: anonymous users may INSERT only; operators may read/delete.
ALTER TABLE public.wifi_voucher_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wifi_voucher_submissions FROM anon, authenticated;
GRANT INSERT ON TABLE public.wifi_voucher_submissions TO anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.wifi_voucher_submissions TO authenticated;

DROP POLICY IF EXISTS "Public can submit wifi voucher registration" ON public.wifi_voucher_submissions;
CREATE POLICY "Public can submit wifi voucher registration"
  ON public.wifi_voucher_submissions FOR INSERT TO anon, authenticated
  WITH CHECK (length(trim(full_name)) > 0);

DROP POLICY IF EXISTS "Authenticated operators can read voucher submissions" ON public.wifi_voucher_submissions;
CREATE POLICY "Authenticated operators can read voucher submissions"
  ON public.wifi_voucher_submissions FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Authenticated operators can delete voucher submissions" ON public.wifi_voucher_submissions;
CREATE POLICY "Authenticated operators can delete voucher submissions"
  ON public.wifi_voucher_submissions FOR DELETE TO authenticated
  USING (auth.uid() IS NOT NULL);

-- Lock down legacy cmms_users table completely from browser clients.
ALTER TABLE public.cmms_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cmms_users FROM anon, authenticated;

-- 18. DELTA MONITOR WATERMARK STATE
CREATE TABLE IF NOT EXISTS public.monitor_state (
  id TEXT PRIMARY KEY,
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() - INTERVAL '24 hours'),
  last_sync_status TEXT NOT NULL DEFAULT 'idle',
  last_delta_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.monitor_state (id, last_checked_at, last_sync_status, last_delta_count)
VALUES ('cmms_default', NOW() - INTERVAL '24 hours', 'idle', 0)
ON CONFLICT (id) DO NOTHING;

-- 19. DELTA MONITOR STRUCTURED ALERTS
CREATE TABLE IF NOT EXISTS public.cmms_deltas (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE,
  source_table TEXT NOT NULL,
  source_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Operations',
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('critical', 'warning', 'info')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unacknowledged' CHECK (
    status IN ('unacknowledged', 'acknowledged', 'resolved')
  ),
  acknowledged_by TEXT,
  acknowledged_at TIMESTAMPTZ,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cmms_deltas_status_detected
  ON public.cmms_deltas (status, detected_at DESC);

CREATE INDEX IF NOT EXISTS idx_cmms_deltas_detected
  ON public.cmms_deltas (detected_at DESC);

ALTER TABLE public.monitor_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.monitor_state FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.monitor_state TO authenticated;
DROP POLICY IF EXISTS "Authenticated operators monitor_state access" ON public.monitor_state;
CREATE POLICY "Authenticated operators monitor_state access"
  ON public.monitor_state FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

ALTER TABLE public.cmms_deltas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cmms_deltas FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cmms_deltas TO authenticated;
DROP POLICY IF EXISTS "Authenticated operators cmms_deltas access" ON public.cmms_deltas;
CREATE POLICY "Authenticated operators cmms_deltas access"
  ON public.cmms_deltas FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.cmms_deltas;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.monitor_state;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

-- 20. CONTINUOUS IMPROVEMENT AI RESEARCH PROPOSALS
CREATE TABLE IF NOT EXISTS public.improvement_research (
  id TEXT PRIMARY KEY,
  focus_area TEXT NOT NULL DEFAULT 'All Areas',
  category TEXT NOT NULL DEFAULT 'Operations',
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  title TEXT NOT NULL,
  problem_observed TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  expected_impact TEXT NOT NULL DEFAULT '',
  implementation_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'new' CHECK (
    status IN ('new', 'planned', 'implemented', 'dismissed')
  ),
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_improvement_research_status_created
  ON public.improvement_research (status, created_at DESC);

INSERT INTO public.monitor_state (id, last_checked_at, last_sync_status, last_delta_count)
VALUES ('research_agent', NOW() - INTERVAL '24 hours', 'idle', 0)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.improvement_research ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.improvement_research FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.improvement_research TO authenticated;
DROP POLICY IF EXISTS "Authenticated operators improvement_research access" ON public.improvement_research;
CREATE POLICY "Authenticated operators improvement_research access"
  ON public.improvement_research FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.improvement_research;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.cmms_state;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END $$;



