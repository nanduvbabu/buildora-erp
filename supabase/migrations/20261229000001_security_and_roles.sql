-- Buildora fix pack, part 1: who can see and change what.
-- Replaces every open rule with one based on the person's role and project team.
-- Safe to run more than once. Run together with the matching app version: salaries move to their own table.

-- ---------------------------------------------------------------- roles
INSERT INTO public.roles (name, description) VALUES
  ('DIRECTOR', 'Approves large orders, payments and variations'),
  ('MD', 'Managing director: final approval on the largest amounts'),
  ('PURCHASE_HEAD', 'Runs purchasing and approves orders'),
  ('ACCOUNTS_HEAD', 'Runs billing, payments and accounts'),
  ('QS', 'Quantity surveyor: BOQ, measurement and variations')
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.role_permissions (role_name, menu_key, can_read, can_create, can_edit, can_delete, can_approve) VALUES
  ('ADMIN','Overview',true,true,true,true,true), ('ADMIN','Core HR',true,true,true,true,true), ('ADMIN','Operations',true,true,true,true,true), ('ADMIN','Resources',true,true,true,true,true), ('ADMIN','Finance',true,true,true,true,true), ('ADMIN','Settings',true,true,true,true,true),
  ('PROJECT_MANAGER','Overview',true,true,true,false,true), ('PROJECT_MANAGER','Operations',true,true,true,true,true), ('PROJECT_MANAGER','Resources',true,true,true,false,true), ('PROJECT_MANAGER','Core HR',true,true,true,false,true), ('PROJECT_MANAGER','Finance',true,true,true,false,true), ('PROJECT_MANAGER','Settings',false,false,false,false,false),
  ('ENGINEER','Overview',true,false,false,false,false), ('ENGINEER','Operations',true,true,true,false,false), ('ENGINEER','Resources',true,true,true,false,false), ('ENGINEER','Core HR',true,false,false,false,false), ('ENGINEER','Finance',true,true,true,false,false), ('ENGINEER','Settings',false,false,false,false,false),
  ('VIEWER','Overview',true,false,false,false,false), ('VIEWER','Operations',true,false,false,false,false), ('VIEWER','Resources',true,false,false,false,false), ('VIEWER','Core HR',true,false,false,false,false), ('VIEWER','Finance',false,false,false,false,false), ('VIEWER','Settings',false,false,false,false,false),
  ('HR_MANAGER','Finance',true,true,true,false,false), ('HR_MANAGER','Operations',false,false,false,false,false), ('HR_MANAGER','Resources',false,false,false,false,false),
  ('DIRECTOR','Overview',true,true,true,false,true), ('DIRECTOR','Operations',true,true,true,false,true), ('DIRECTOR','Resources',true,true,true,false,true), ('DIRECTOR','Core HR',true,false,false,false,true), ('DIRECTOR','Finance',true,true,true,false,true), ('DIRECTOR','Settings',false,false,false,false,false),
  ('MD','Overview',true,true,true,false,true), ('MD','Operations',true,true,true,false,true), ('MD','Resources',true,true,true,false,true), ('MD','Core HR',true,false,false,false,true), ('MD','Finance',true,true,true,false,true), ('MD','Settings',false,false,false,false,false),
  ('PURCHASE_HEAD','Overview',true,false,false,false,false), ('PURCHASE_HEAD','Operations',true,false,false,false,false), ('PURCHASE_HEAD','Resources',true,true,true,true,true), ('PURCHASE_HEAD','Core HR',true,false,false,false,false), ('PURCHASE_HEAD','Finance',true,true,true,false,false), ('PURCHASE_HEAD','Settings',false,false,false,false,false),
  ('ACCOUNTS_HEAD','Overview',true,false,false,false,false), ('ACCOUNTS_HEAD','Operations',true,true,true,false,true), ('ACCOUNTS_HEAD','Resources',true,true,true,false,true), ('ACCOUNTS_HEAD','Core HR',true,false,false,false,false), ('ACCOUNTS_HEAD','Finance',true,true,true,true,true), ('ACCOUNTS_HEAD','Settings',false,false,false,false,false),
  ('QS','Overview',true,false,false,false,false), ('QS','Operations',true,true,true,false,true), ('QS','Resources',true,true,true,false,false), ('QS','Core HR',true,false,false,false,false), ('QS','Finance',true,true,true,false,false), ('QS','Settings',false,false,false,false,false)
ON CONFLICT (role_name, menu_key) DO NOTHING;
UPDATE public.role_permissions SET can_delete = true, can_approve = true WHERE role_name = 'Admin';
UPDATE public.role_permissions SET can_delete = true WHERE role_name = 'HR_MANAGER' AND menu_key = 'Core HR';

-- ---------------------------------------------------------------- helpers
CREATE OR REPLACE FUNCTION public.fn_norm_role(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE upper(regexp_replace(trim(coalesce(p, '')), '[\s-]+', '_', 'g')) WHEN 'PM' THEN 'PROJECT_MANAGER' WHEN 'SITE_ENGINEER' THEN 'ENGINEER' ELSE upper(regexp_replace(trim(coalesce(p, '')), '[\s-]+', '_', 'g')) END
$$;
/* The signed-in person's role; NULL when signed out or suspended. */
CREATE OR REPLACE FUNCTION public.fn_my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.fn_norm_role(role) FROM public.app_users WHERE auth_id = auth.uid() AND coalesce(status, 'Active') = 'Active' LIMIT 1
$$;
CREATE OR REPLACE FUNCTION public.fn_my_employee() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT employee_id FROM public.app_users WHERE auth_id = auth.uid() AND coalesce(status, 'Active') = 'Active' LIMIT 1
$$;
CREATE OR REPLACE FUNCTION public.is_admin_user() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(public.fn_my_role() IN ('SUPER_ADMIN', 'ADMIN'), false)
$$;
CREATE OR REPLACE FUNCTION public.fn_role_in(VARIADIC p text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(public.fn_my_role() = ANY (p) OR public.is_admin_user(), false)
$$;
/* Reads the Roles & Permissions grid. Administrators always pass. */
CREATE OR REPLACE FUNCTION public.fn_can(p_menu text, p_action text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_admin_user() OR coalesce((
    SELECT bool_or(CASE p_action WHEN 'read' THEN can_read WHEN 'create' THEN can_create WHEN 'edit' THEN can_edit WHEN 'delete' THEN can_delete WHEN 'approve' THEN can_approve ELSE false END)
    FROM public.role_permissions WHERE public.fn_norm_role(role_name) = public.fn_my_role() AND menu_key = p_menu), false)
$$;
/* Roles that work across the whole company rather than on one project team. */
CREATE OR REPLACE FUNCTION public.fn_company_wide() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.fn_role_in('DIRECTOR', 'MD', 'ACCOUNTS_HEAD', 'PURCHASE_HEAD', 'QS')
$$;
CREATE OR REPLACE FUNCTION public.is_project_member(p_project_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.fn_my_role() IS NOT NULL AND EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = p_project_id AND pm.user_id = auth.uid())
$$;
CREATE OR REPLACE FUNCTION public.fn_sees_project(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.fn_company_wide() OR public.is_project_member(p)
$$;
/* Roles that may see prices, budgets, billing and margin. */
CREATE OR REPLACE FUNCTION public.fn_sees_money() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.fn_role_in('PROJECT_MANAGER', 'DIRECTOR', 'MD', 'ACCOUNTS_HEAD', 'PURCHASE_HEAD', 'QS')
$$;
CREATE OR REPLACE FUNCTION public.fn_sees_pay() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.fn_role_in('HR_MANAGER', 'ACCOUNTS_HEAD', 'DIRECTOR', 'MD')
$$;
CREATE OR REPLACE FUNCTION public.fn_manages(p_employee uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee AND e.manager_id = public.fn_my_employee())
$$;
CREATE OR REPLACE FUNCTION public.fn_named_approver(p_module text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.approval_workflows w WHERE w.module = p_module AND (
    (w.approver_type = 'ROLE' AND public.fn_norm_role(w.approver_value) = public.fn_my_role())
    OR (w.approver_type = 'USER' AND w.approver_value IN (SELECT x FROM public.app_users u, unnest(ARRAY[u.id::text, u.employee_id::text, u.auth_id::text]) x WHERE u.auth_id = auth.uid()))))
$$;

-- ---------------------------------------------------------------- nobody signed out reads or writes anything
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t); END LOOP;
END $$;

-- ---------------------------------------------------------------- salaries get their own table
CREATE TABLE IF NOT EXISTS public.employee_pay (
  employee_id uuid PRIMARY KEY REFERENCES public.employees(id) ON DELETE CASCADE,
  salary numeric NOT NULL DEFAULT 0 CHECK (salary >= 0),
  updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.employee_pay ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_pay FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_pay TO authenticated;
INSERT INTO public.employee_pay (employee_id, salary) SELECT id, greatest(salary, 0) FROM public.employees WHERE salary IS NOT NULL ON CONFLICT (employee_id) DO NOTHING;

/* Anything written to employees.salary goes to employee_pay, so the staff directory never carries it. */
CREATE OR REPLACE FUNCTION public.fn_move_salary() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.salary IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.employee_pay (employee_id, salary) VALUES (NEW.id, NEW.salary) ON CONFLICT (employee_id) DO UPDATE SET salary = EXCLUDED.salary, updated_at = now();
  UPDATE public.employees SET salary = NULL WHERE id = NEW.id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_move_salary ON public.employees;
CREATE TRIGGER trg_move_salary AFTER INSERT OR UPDATE OF salary ON public.employees FOR EACH ROW WHEN (NEW.salary IS NOT NULL) EXECUTE FUNCTION public.fn_move_salary();
UPDATE public.employees SET salary = salary WHERE salary IS NOT NULL;

-- ---------------------------------------------------------------- people may edit only harmless parts of their own record
CREATE OR REPLACE FUNCTION public.fn_guard_employee() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.fn_can('Core HR', 'edit') AND public.fn_role_in('HR_MANAGER') OR pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  IF (to_jsonb(NEW) - ARRAY['phone','avatar_url','updated_at']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['phone','avatar_url','updated_at']) THEN
    RAISE EXCEPTION 'You can change only your phone number and photo. Ask HR for other changes.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_employee ON public.employees;
CREATE TRIGGER trg_guard_employee BEFORE UPDATE ON public.employees FOR EACH ROW EXECUTE FUNCTION public.fn_guard_employee();

CREATE OR REPLACE FUNCTION public.fn_guard_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF public.is_admin_user() THEN
    IF public.fn_my_role() <> 'SUPER_ADMIN' AND ('SUPER_ADMIN' IN (public.fn_norm_role(NEW.role), CASE WHEN TG_OP = 'UPDATE' THEN public.fn_norm_role(OLD.role) END)) THEN
      RAISE EXCEPTION 'Only a Super Admin can change a Super Admin account' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' OR (to_jsonb(NEW) - ARRAY['last_login','avatar_url']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['last_login','avatar_url']) THEN
    RAISE EXCEPTION 'Only an administrator can change roles and access' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_user ON public.app_users;
CREATE TRIGGER trg_guard_user BEFORE INSERT OR UPDATE ON public.app_users FOR EACH ROW EXECUTE FUNCTION public.fn_guard_user();
ALTER TABLE public.app_users DROP COLUMN IF EXISTS password;

-- ---------------------------------------------------------------- creators and managers join the project team
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS created_by uuid DEFAULT auth.uid();
CREATE OR REPLACE FUNCTION public.fn_project_team() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' AND auth.uid() IS NOT NULL THEN
    INSERT INTO public.project_members (project_id, user_id, role, created_by) VALUES (NEW.id, auth.uid(), 'project_manager', auth.uid()) ON CONFLICT (project_id, user_id) DO NOTHING;
  END IF;
  IF NEW.manager_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.manager_id IS DISTINCT FROM OLD.manager_id) THEN
    INSERT INTO public.project_members (project_id, user_id, role, created_by)
    SELECT NEW.id, u.auth_id, 'project_manager', auth.uid() FROM public.app_users u JOIN auth.users a ON a.id = u.auth_id WHERE u.employee_id = NEW.manager_id ON CONFLICT (project_id, user_id) DO NOTHING;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_project_team ON public.projects;
CREATE TRIGGER trg_project_team AFTER INSERT OR UPDATE OF manager_id ON public.projects FOR EACH ROW EXECUTE FUNCTION public.fn_project_team();

-- ---------------------------------------------------------------- one clear set of rules per table
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND tablename NOT IN ('rfis','submittals','drawings','vendor_quotes') LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

DO $$
DECLARE d record; w text;
BEGIN
  FOR d IN SELECT * FROM (VALUES
    -- table, read rule, add rule, change rule, delete rule
    ('app_users', 'auth_id = auth.uid() OR public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'',''DIRECTOR'',''MD'')', 'public.is_admin_user()', 'auth_id = auth.uid() OR public.is_admin_user()', 'public.is_admin_user()'),
    ('employees', 'public.fn_my_role() IS NOT NULL', 'public.fn_role_in(''HR_MANAGER'') AND public.fn_can(''Core HR'',''create'')', 'id = public.fn_my_employee() OR (public.fn_role_in(''HR_MANAGER'') AND public.fn_can(''Core HR'',''edit''))', 'public.fn_role_in(''HR_MANAGER'') AND public.fn_can(''Core HR'',''delete'')'),
    ('employee_pay', 'employee_id = public.fn_my_employee() OR public.fn_sees_pay()', 'public.fn_role_in(''HR_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'')'),
    ('payroll_runs', 'employee_id = public.fn_my_employee() OR public.fn_sees_pay()', 'public.fn_role_in(''HR_MANAGER'',''ACCOUNTS_HEAD'')', 'public.fn_role_in(''HR_MANAGER'',''ACCOUNTS_HEAD'')', 'public.fn_role_in(''HR_MANAGER'')'),
    ('attendance', 'employee_id = public.fn_my_employee() OR public.fn_sees_pay() OR public.fn_role_in(''PROJECT_MANAGER'',''ENGINEER'')', 'public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'',''ENGINEER'')', 'public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'',''ENGINEER'')', 'public.fn_role_in(''HR_MANAGER'')'),
    ('attendance_audit_log', 'employee_id = public.fn_my_employee() OR public.fn_sees_pay() OR public.fn_role_in(''PROJECT_MANAGER'',''ENGINEER'')', 'public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'',''ENGINEER'')', NULL, NULL),
    ('leave_requests', 'employee_id = public.fn_my_employee() OR public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'',''DIRECTOR'',''MD'',''ACCOUNTS_HEAD'') OR public.fn_manages(employee_id) OR public.fn_named_approver(''LEAVE'')', 'employee_id = public.fn_my_employee() OR public.fn_role_in(''HR_MANAGER'')', 'employee_id = public.fn_my_employee() OR public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'',''DIRECTOR'',''MD'') OR public.fn_manages(employee_id) OR public.fn_named_approver(''LEAVE'')', 'public.fn_role_in(''HR_MANAGER'') OR (employee_id = public.fn_my_employee() AND status = ''Pending'')'),
    ('leave_balances', 'employee_id = public.fn_my_employee() OR public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'',''DIRECTOR'',''MD'') OR public.fn_manages(employee_id)', 'public.fn_role_in(''HR_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'')'),
    ('shifts', 'public.fn_my_role() IS NOT NULL', 'public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'')'),
    ('employee_shifts', 'public.fn_my_role() IS NOT NULL', 'public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'',''PROJECT_MANAGER'')'),
    ('departments', 'public.fn_my_role() IS NOT NULL', 'public.fn_role_in(''HR_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'')', 'public.is_admin_user()'),
    ('job_roles', 'public.fn_my_role() IS NOT NULL', 'public.fn_role_in(''HR_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'')', 'public.is_admin_user()'),
    ('hr_documents', 'employee_id = public.fn_my_employee() OR public.fn_role_in(''HR_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'')'),
    ('company_documents', 'public.fn_my_role() IS NOT NULL', 'public.fn_role_in(''HR_MANAGER'')', 'public.fn_role_in(''HR_MANAGER'')', 'public.is_admin_user()'),
    ('company_settings', 'public.fn_my_role() IS NOT NULL', 'public.is_admin_user()', 'public.is_admin_user()', 'public.is_admin_user()'),
    ('approval_workflows', 'public.fn_my_role() IS NOT NULL', 'public.is_admin_user()', 'public.is_admin_user()', 'public.is_admin_user()'),
    ('approval_rules', 'public.fn_my_role() IS NOT NULL', 'public.is_admin_user()', 'public.is_admin_user()', 'public.is_admin_user()'),
    ('role_permissions', 'public.fn_my_role() IS NOT NULL', 'public.fn_my_role() = ''SUPER_ADMIN''', 'public.fn_my_role() = ''SUPER_ADMIN''', 'public.fn_my_role() = ''SUPER_ADMIN'''),
    ('roles', 'public.fn_my_role() IS NOT NULL', 'public.fn_my_role() = ''SUPER_ADMIN''', 'public.fn_my_role() = ''SUPER_ADMIN''', 'public.fn_my_role() = ''SUPER_ADMIN'''),
    ('permissions', 'public.fn_my_role() IS NOT NULL', NULL, NULL, NULL),
    ('cost_codes', 'public.fn_my_role() IS NOT NULL', 'public.fn_role_in(''QS'')', 'public.fn_role_in(''QS'')', 'public.is_admin_user()'),
    ('audit_log', 'public.is_admin_user()', NULL, NULL, NULL),
    ('audit_logs', 'public.is_admin_user()', NULL, NULL, NULL),
    ('projects', 'created_by = auth.uid() OR public.fn_sees_project(id) OR public.fn_my_role() = ''HR_MANAGER''', 'public.fn_role_in(''PROJECT_MANAGER'',''DIRECTOR'',''MD'') AND public.fn_can(''Operations'',''create'')', 'public.fn_role_in(''PROJECT_MANAGER'',''DIRECTOR'',''MD'') AND public.fn_sees_project(id)', 'public.is_admin_user()'),
    ('project_members', 'user_id = auth.uid() OR public.fn_sees_project(project_id)', 'public.fn_role_in(''PROJECT_MANAGER'') AND public.fn_sees_project(project_id)', 'public.fn_role_in(''PROJECT_MANAGER'') AND public.fn_sees_project(project_id)', 'public.fn_role_in(''PROJECT_MANAGER'') AND public.fn_sees_project(project_id)'),
    ('tasks', 'project_id IS NULL OR public.fn_sees_project(project_id) OR assigned_to = public.fn_my_employee()', 'public.fn_can(''Operations'',''create'') AND (project_id IS NULL OR public.fn_sees_project(project_id))', 'public.fn_can(''Operations'',''edit'') AND (project_id IS NULL OR public.fn_sees_project(project_id) OR assigned_to = public.fn_my_employee())', 'public.fn_can(''Operations'',''delete'') AND (project_id IS NULL OR public.fn_sees_project(project_id))'),
    ('site_reports', 'public.fn_sees_project(project_id) OR submitted_by = public.fn_my_employee()', 'public.fn_can(''Operations'',''create'') AND public.fn_sees_project(project_id)', 'public.fn_can(''Operations'',''edit'') AND public.fn_sees_project(project_id)', 'public.fn_can(''Operations'',''delete'') AND public.fn_sees_project(project_id)'),
    ('safety_incidents', 'project_id IS NULL OR public.fn_sees_project(project_id) OR reported_by = public.fn_my_employee()', 'public.fn_can(''Operations'',''create'') AND (project_id IS NULL OR public.fn_sees_project(project_id))', 'public.fn_can(''Operations'',''edit'') AND (project_id IS NULL OR public.fn_sees_project(project_id))', 'public.fn_can(''Operations'',''delete'') AND (project_id IS NULL OR public.fn_sees_project(project_id))'),
    ('expenses', 'submitted_by = public.fn_my_employee() OR (public.fn_sees_money() AND (project_id IS NULL OR public.fn_sees_project(project_id))) OR public.fn_named_approver(''EXPENSE'')', 'public.fn_can(''Finance'',''create'') AND (submitted_by = public.fn_my_employee() OR public.fn_role_in(''ACCOUNTS_HEAD'',''PROJECT_MANAGER''))', 'submitted_by = public.fn_my_employee() OR public.fn_role_in(''ACCOUNTS_HEAD'',''DIRECTOR'',''MD'') OR (public.fn_role_in(''PROJECT_MANAGER'') AND public.fn_sees_project(project_id)) OR public.fn_named_approver(''EXPENSE'')', 'public.fn_role_in(''ACCOUNTS_HEAD'') AND status <> ''Paid'' OR (submitted_by = public.fn_my_employee() AND status = ''Pending'')'),
    ('purchase_orders', 'project_id IS NULL AND public.fn_sees_money() OR public.fn_sees_project(project_id) AND public.fn_my_role() <> ''VIEWER''', 'public.fn_can(''Resources'',''create'') AND (project_id IS NULL OR public.fn_sees_project(project_id))', 'public.fn_can(''Resources'',''edit'') AND (project_id IS NULL OR public.fn_sees_project(project_id))', 'public.fn_can(''Resources'',''edit'') AND status IN (''Draft'',''Pending Approval'',''Cancelled'')')
  ) AS v(t, r, a, u, x) LOOP
    IF to_regclass('public.' || d.t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('CREATE POLICY "%s_read" ON public.%I FOR SELECT TO authenticated USING (%s)', d.t, d.t, d.r);
    IF d.a IS NOT NULL THEN EXECUTE format('CREATE POLICY "%s_add" ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)', d.t, d.t, d.a); END IF;
    IF d.u IS NOT NULL THEN EXECUTE format('CREATE POLICY "%s_change" ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', d.t, d.t, d.u, d.u); END IF;
    IF d.x IS NOT NULL THEN EXECUTE format('CREATE POLICY "%s_remove" ON public.%I FOR DELETE TO authenticated USING (%s)', d.t, d.t, d.x); END IF;
  END LOOP;

  -- shared lists: everyone signed in reads, purchasing and project staff keep them up to date
  FOREACH w IN ARRAY ARRAY['clients','contractors','vendors','materials','equipment'] LOOP
    EXECUTE format('CREATE POLICY "%s_read" ON public.%I FOR SELECT TO authenticated USING (public.fn_my_role() IS NOT NULL)', w, w);
    EXECUTE format('CREATE POLICY "%s_add" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.fn_can(''Resources'',''create''))', w, w);
    EXECUTE format('CREATE POLICY "%s_change" ON public.%I FOR UPDATE TO authenticated USING (public.fn_can(''Resources'',''edit'')) WITH CHECK (public.fn_can(''Resources'',''edit''))', w, w);
    EXECUTE format('CREATE POLICY "%s_remove" ON public.%I FOR DELETE TO authenticated USING (public.fn_can(''Resources'',''delete''))', w, w);
  END LOOP;

  -- project records: read by the project team, written by people whose role allows it
  FOREACH w IN ARRAY ARRAY['wbs_phases','boq_versions','boq_items','subcontracts','measurement_sheets','variations','labor_allocations','equipment_usage','equipment_maintenance','stock_transfers','stores','daily_site_reports','site_report_progress','site_report_photos','task_dependencies','schedule_baselines','project_milestones','quality_inspections','ncr_reports','snag_items','safety_observations','toolbox_talks','work_permits','purchase_requisitions','pr_items','po_headers','po_items','goods_receipts','grn_items'] LOOP
    EXECUTE format('CREATE POLICY "%s_read" ON public.%I FOR SELECT TO authenticated USING (public.fn_sees_project(project_id))', w, w);
    EXECUTE format('CREATE POLICY "%s_add" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.fn_sees_project(project_id) AND (public.fn_can(''Operations'',''create'') OR public.fn_role_in(''PURCHASE_HEAD'')))', w, w);
    EXECUTE format('CREATE POLICY "%s_change" ON public.%I FOR UPDATE TO authenticated USING (public.fn_sees_project(project_id) AND (public.fn_can(''Operations'',''edit'') OR public.fn_role_in(''PURCHASE_HEAD''))) WITH CHECK (public.fn_sees_project(project_id))', w, w);
    EXECUTE format('CREATE POLICY "%s_remove" ON public.%I FOR DELETE TO authenticated USING (public.fn_sees_project(project_id) AND public.fn_can(''Operations'',''delete''))', w, w);
  END LOOP;

  -- money records: only roles that may see prices
  FOREACH w IN ARRAY ARRAY['budget_lines','client_invoices','client_receipts','vendor_bills','payment_certificates'] LOOP
    EXECUTE format('CREATE POLICY "%s_read" ON public.%I FOR SELECT TO authenticated USING (public.fn_sees_money() AND public.fn_sees_project(project_id))', w, w);
    EXECUTE format('CREATE POLICY "%s_add" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.fn_sees_money() AND public.fn_sees_project(project_id))', w, w);
    EXECUTE format('CREATE POLICY "%s_change" ON public.%I FOR UPDATE TO authenticated USING (public.fn_sees_money() AND public.fn_sees_project(project_id)) WITH CHECK (public.fn_sees_money() AND public.fn_sees_project(project_id))', w, w);
  END LOOP;
  CREATE POLICY "budget_lines_remove" ON public.budget_lines FOR DELETE TO authenticated USING (public.fn_sees_money() AND public.fn_sees_project(project_id));
  CREATE POLICY "client_receipts_remove" ON public.client_receipts FOR DELETE TO authenticated USING (public.fn_role_in('ACCOUNTS_HEAD'));

  -- ledgers: written by posting rules only. Site staff may record stock going out.
  CREATE POLICY "cost_ledger_read" ON public.cost_ledger FOR SELECT TO authenticated USING (public.fn_sees_money() AND public.fn_sees_project(project_id));
  CREATE POLICY "stock_ledger_read" ON public.stock_ledger FOR SELECT TO authenticated USING (public.fn_sees_project(project_id));
  CREATE POLICY "stock_ledger_issue" ON public.stock_ledger FOR INSERT TO authenticated WITH CHECK (tx_type = 'issue' AND quantity < 0 AND public.fn_sees_project(project_id) AND public.fn_can('Resources', 'create'));
END $$;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.cost_ledger, public.audit_log FROM authenticated;
REVOKE UPDATE, DELETE, TRUNCATE ON public.stock_ledger FROM authenticated;
DO $$ BEGIN IF to_regclass('public.audit_logs') IS NOT NULL THEN EXECUTE 'REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_logs FROM authenticated'; END IF; END $$;

-- ---------------------------------------------------------------- files: private folders for staff papers, receipts and company files
UPDATE storage.buckets SET public = false WHERE id IN ('hr_documents', 'receipts', 'company_documents');
INSERT INTO storage.buckets (id, name, public) VALUES ('receipts', 'receipts', false) ON CONFLICT (id) DO NOTHING;
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname IN
    ('Public Access hr_documents','Auth Insert','Auth Update','Auth Delete','Company Docs Auth Insert','Company Docs Auth Update','Company Docs Auth Delete','Public Access company_documents','Company Docs Public Access','Auth Users Upload',
     'buildora_hr_files','buildora_company_read','buildora_company_write','buildora_receipts_add','buildora_receipts_read','buildora_avatar_add') LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
  END LOOP;
  FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND (coalesce(qual, '') || coalesce(with_check, '')) ~ '(hr_documents|company_documents|receipts)' LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
  END LOOP;
END $$;
CREATE POLICY "buildora_hr_files" ON storage.objects FOR ALL TO authenticated USING (bucket_id = 'hr_documents' AND public.fn_role_in('HR_MANAGER')) WITH CHECK (bucket_id = 'hr_documents' AND public.fn_role_in('HR_MANAGER'));
CREATE POLICY "buildora_company_read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'company_documents' AND public.fn_my_role() IS NOT NULL);
CREATE POLICY "buildora_company_write" ON storage.objects FOR ALL TO authenticated USING (bucket_id = 'company_documents' AND public.fn_role_in('HR_MANAGER')) WITH CHECK (bucket_id = 'company_documents' AND public.fn_role_in('HR_MANAGER'));
CREATE POLICY "buildora_receipts_add" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'receipts' AND public.fn_can('Finance', 'create'));
CREATE POLICY "buildora_receipts_read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'receipts' AND (owner = auth.uid() OR public.fn_sees_money()));
CREATE POLICY "buildora_avatar_add" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'avatars' AND public.fn_my_role() IS NOT NULL);

-- ---------------------------------------------------------------- history for the records that had none
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['app_users','company_settings','role_permissions','employee_pay','leave_requests','purchase_orders','client_receipts','project_members','measurement_sheets','goods_receipts','purchase_requisitions','budget_lines'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_%s ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_audit_%s AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_audit_log()', t, t);
  END LOOP;
END $$;
