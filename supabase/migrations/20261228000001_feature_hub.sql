-- Optional setup for the Feature Hub. Adds only; it does not alter or remove any existing table, column, rule or row.
-- Needed for: RFIs, Submittals, Drawing register, Vendor quote comparison, Project team access, Audit trail.
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.rfis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  rfi_number text NOT NULL UNIQUE, subject text NOT NULL, question text NOT NULL, asked_to text, due_date date,
  cost_impact text NOT NULL DEFAULT 'unknown' CHECK (cost_impact IN ('unknown','none','yes')), time_impact_days integer NOT NULL DEFAULT 0,
  answer text, answered_on date, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid());

CREATE TABLE IF NOT EXISTS public.submittals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  submittal_number text NOT NULL UNIQUE, title text NOT NULL, submittal_type text NOT NULL DEFAULT 'Material sample', revision integer NOT NULL DEFAULT 0,
  reviewer text, due_date date, remarks text, status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','approved_as_noted','revise','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid());

CREATE TABLE IF NOT EXISTS public.drawings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  drawing_number text NOT NULL, title text NOT NULL, discipline text NOT NULL DEFAULT 'Architectural', revision text NOT NULL DEFAULT 'R0', issued_on date NOT NULL DEFAULT CURRENT_DATE,
  file_link text, status text NOT NULL DEFAULT 'current' CHECK (status IN ('current','superseded')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid(), UNIQUE (project_id, drawing_number, revision));

CREATE TABLE IF NOT EXISTS public.vendor_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  package_name text NOT NULL, item text NOT NULL, unit text NOT NULL, quantity numeric(15,3) NOT NULL DEFAULT 0 CHECK (quantity >= 0), vendor_id uuid REFERENCES public.vendors(id),
  unit_rate numeric(15,2) NOT NULL DEFAULT 0 CHECK (unit_rate >= 0), gst_rate numeric(5,2) NOT NULL DEFAULT 18, freight numeric(15,2) NOT NULL DEFAULT 0, delivery_days integer NOT NULL DEFAULT 0,
  remarks text, status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','selected','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid());

-- People with the Viewer role may read but not write.
CREATE OR REPLACE FUNCTION public.feature_hub_may_write(p_project uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (public.is_project_member(p_project) OR public.is_admin_user())
     AND EXISTS (SELECT 1 FROM public.app_users u WHERE u.auth_id = auth.uid() AND upper(u.role) <> 'VIEWER')
$$;
REVOKE ALL ON FUNCTION public.feature_hub_may_write(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.feature_hub_may_write(uuid) TO authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rfis','submittals','drawings','vendor_quotes'] LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%s_project ON public.%I(project_id)', t, t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "%s_read" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "%s_read" ON public.%I FOR SELECT TO authenticated USING (public.is_project_member(project_id) OR public.is_admin_user())', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "%s_add" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "%s_add" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.feature_hub_may_write(project_id) AND created_by = auth.uid())', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "%s_change" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "%s_change" ON public.%I FOR UPDATE TO authenticated USING (public.feature_hub_may_write(project_id)) WITH CHECK (public.feature_hub_may_write(project_id))', t, t);
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_%s ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_audit_%s AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_audit_log()', t, t);
  END LOOP;
END $$;

-- The existing rules ask for permissions named projects/manage and settings/view, which no role has,
-- so not even an administrator could build a project team or open the audit trail. These rules add that for administrators only.
DROP POLICY IF EXISTS "feature_hub_admin_team" ON public.project_members;
CREATE POLICY "feature_hub_admin_team" ON public.project_members FOR ALL TO authenticated USING (public.is_admin_user()) WITH CHECK (public.is_admin_user());
DROP POLICY IF EXISTS "feature_hub_admin_audit" ON public.audit_log;
CREATE POLICY "feature_hub_admin_audit" ON public.audit_log FOR SELECT TO authenticated USING (public.is_admin_user());
