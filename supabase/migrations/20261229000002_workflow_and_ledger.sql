-- Buildora fix pack, part 2: approvals, cost, billing, stock and leave rules, enforced in the database.
-- Safe to run more than once. Run after part 1.

-- ================================================================ approval limits use roles that people really have
ALTER TABLE public.approval_rules DROP CONSTRAINT IF EXISTS approval_rules_doc_type_check;
ALTER TABLE public.approval_rules ADD CONSTRAINT approval_rules_doc_type_check CHECK (doc_type IN ('PR','PO','PAYMENT','VARIATION','INVOICE'));
UPDATE public.approval_rules SET approver_roles = (
  SELECT array_agg(DISTINCT CASE public.fn_norm_role(r) WHEN 'CLIENT' THEN 'MD' ELSE public.fn_norm_role(r) END) FROM unnest(approver_roles) r);
INSERT INTO public.approval_rules (doc_type, min_amount, max_amount, approver_roles)
SELECT * FROM (VALUES ('INVOICE', 0::numeric, 2500000::numeric, ARRAY['ACCOUNTS_HEAD']), ('INVOICE', 2500000.01, NULL, ARRAY['ACCOUNTS_HEAD','DIRECTOR'])) v
WHERE NOT EXISTS (SELECT 1 FROM public.approval_rules WHERE doc_type = 'INVOICE');

CREATE OR REPLACE FUNCTION public.fn_get_required_approvers(p_doc_type text, p_amount numeric, p_is_overrun boolean DEFAULT false)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; n text[];
BEGIN
  SELECT * INTO r FROM public.approval_rules WHERE doc_type = upper(p_doc_type) AND is_active AND p_amount >= min_amount AND (max_amount IS NULL OR p_amount <= max_amount) ORDER BY min_amount DESC LIMIT 1;
  IF NOT FOUND THEN RETURN ARRAY['DIRECTOR','MD']; END IF;
  IF p_is_overrun AND r.overrun_escalate AND r.max_amount IS NOT NULL THEN
    SELECT approver_roles INTO n FROM public.approval_rules WHERE doc_type = upper(p_doc_type) AND is_active AND min_amount > r.max_amount ORDER BY min_amount LIMIT 1;
  END IF;
  RETURN coalesce(n, r.approver_roles);
END $$;

-- ================================================================ every signature is kept
CREATE TABLE IF NOT EXISTS public.document_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), doc_table text NOT NULL, doc_id uuid NOT NULL, project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  step integer NOT NULL DEFAULT 1, role text NOT NULL, decision text NOT NULL DEFAULT 'approved' CHECK (decision IN ('approved','rejected')), is_override boolean NOT NULL DEFAULT false, is_void boolean NOT NULL DEFAULT false,
  signed_by uuid, signed_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_document_approvals_doc ON public.document_approvals (doc_table, doc_id);
ALTER TABLE public.document_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.document_approvals FROM anon, authenticated; GRANT SELECT ON public.document_approvals TO authenticated;
DROP POLICY IF EXISTS "document_approvals_read" ON public.document_approvals;
CREATE POLICY "document_approvals_read" ON public.document_approvals FOR SELECT TO authenticated USING (signed_by = auth.uid() OR public.is_admin_user() OR (project_id IS NOT NULL AND public.fn_sees_project(project_id)) OR (doc_table = 'leave_requests' AND public.fn_role_in('HR_MANAGER')));

CREATE OR REPLACE FUNCTION public.fn_admin_may_override() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_admin_user() AND coalesce((SELECT value <> 'off' FROM public.company_settings WHERE key = 'approval_admin_override'), true)
$$;
/* Signs one document. Returns the roles still missing; empty means fully approved. */
CREATE OR REPLACE FUNCTION public.fn_sign(p_table text, p_id uuid, p_project uuid, p_roles text[], p_all boolean) RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me text := public.fn_my_role(); missing text[]; over boolean := false; need text[] := (SELECT array_agg(public.fn_norm_role(x)) FROM unnest(p_roles) x);
BEGIN
  IF EXISTS (SELECT 1 FROM document_approvals WHERE doc_table = p_table AND doc_id = p_id AND signed_by = auth.uid() AND NOT is_void) THEN RAISE EXCEPTION 'You have already approved this. It is waiting for someone else.'; END IF;
  IF me IS NULL OR NOT (me = ANY (need)) THEN
    IF NOT public.fn_admin_may_override() THEN RAISE EXCEPTION 'This needs approval by %. Your role cannot approve it.', array_to_string(need, CASE WHEN p_all THEN ' and ' ELSE ' or ' END) USING ERRCODE = '42501'; END IF;
    over := true;
  END IF;
  INSERT INTO document_approvals (doc_table, doc_id, project_id, role, is_override, signed_by) VALUES (p_table, p_id, p_project, me, over, auth.uid());
  IF over OR NOT p_all THEN RETURN '{}'; END IF;
  SELECT coalesce(array_agg(x), '{}') INTO missing FROM unnest(need) x WHERE x NOT IN (SELECT role FROM document_approvals WHERE doc_table = p_table AND doc_id = p_id AND NOT is_void);
  RETURN missing;
END $$;

-- ================================================================ cost helpers
ALTER TABLE public.cost_ledger ADD COLUMN IF NOT EXISTS reverses text CHECK (reverses IN ('committed','actual'));
CREATE INDEX IF NOT EXISTS idx_cost_ledger_project_code ON public.cost_ledger (project_id, cost_code_id);
CREATE INDEX IF NOT EXISTS idx_cost_ledger_source ON public.cost_ledger (source_table, source_id);

CREATE OR REPLACE FUNCTION public.fn_unallocated_code() RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid;
BEGIN
  SELECT id INTO v FROM cost_codes WHERE code = '99.99.999';
  IF v IS NULL THEN
    INSERT INTO cost_codes (code, group_code, work_type_code, item_code, name, cost_type) VALUES ('99.99.999','99','99','999','Not yet allocated','overhead') ON CONFLICT (code) DO UPDATE SET is_active = true RETURNING id INTO v;
  END IF;
  RETURN v;
END $$;
/* Shares an amount between cost codes by weight. Rounding differences go to the largest share. */
CREATE OR REPLACE FUNCTION public.fn_split(p_total numeric, p_gst numeric, p_codes uuid[], p_weights numeric[]) RETURNS TABLE (code uuid, amount numeric, gst numeric) LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH w AS (SELECT coalesce(c, public.fn_unallocated_code()) c, sum(greatest(coalesce(x, 0), 0)) x FROM unnest(p_codes, p_weights) t(c, x) GROUP BY 1),
  s AS (SELECT c, CASE WHEN sum(x) OVER () > 0 THEN x / sum(x) OVER () ELSE 1.0 / count(*) OVER () END f, row_number() OVER (ORDER BY x DESC, c) n FROM w),
  r AS (SELECT c, n, round(p_total * f, 2) a, round(p_gst * f, 2) g FROM s)
  SELECT c, a + CASE WHEN n = 1 THEN p_total - sum(a) OVER () ELSE 0 END, g + CASE WHEN n = 1 THEN p_gst - sum(g) OVER () ELSE 0 END FROM r
$$;
CREATE OR REPLACE FUNCTION public.fn_post_cost(p_project uuid, p_kind text, p_total numeric, p_gst numeric, p_codes uuid[], p_weights numeric[], p_table text, p_id uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO cost_ledger (project_id, cost_code_id, entry_type, amount, gst_amount, source_table, source_id, created_by)
  SELECT p_project, s.code, p_kind, s.amount, s.gst, p_table, p_id, auth.uid() FROM fn_split(p_total, coalesce(p_gst, 0), CASE WHEN coalesce(cardinality(p_codes), 0) = 0 THEN ARRAY[fn_unallocated_code()] ELSE p_codes END, CASE WHEN coalesce(cardinality(p_codes), 0) = 0 THEN ARRAY[1::numeric] ELSE p_weights END) s WHERE s.amount <> 0
$$;
/* Cancels whatever is still standing for one document. */
CREATE OR REPLACE FUNCTION public.fn_unpost_cost(p_kind text, p_table text, p_id uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO cost_ledger (project_id, cost_code_id, entry_type, reverses, amount, gst_amount, source_table, source_id, created_by)
  SELECT project_id, cost_code_id, 'reversal', p_kind, -sum(amount), -sum(gst_amount), p_table, p_id, auth.uid() FROM cost_ledger
  WHERE source_table = p_table AND source_id = p_id AND (entry_type = p_kind OR reverses = p_kind) GROUP BY project_id, cost_code_id HAVING sum(amount) <> 0
$$;
UPDATE public.cost_ledger SET reverses = CASE WHEN source_table = 'po_headers' THEN 'committed' ELSE 'actual' END WHERE entry_type = 'reversal' AND reverses IS NULL;
REVOKE ALL ON FUNCTION public.fn_post_cost(uuid,text,numeric,numeric,uuid[],numeric[],text,uuid), public.fn_unpost_cost(text,text,uuid), public.fn_sign(text,uuid,uuid,text[],boolean), public.fn_split(numeric,numeric,uuid[],numeric[]), public.fn_unallocated_code() FROM PUBLIC, anon, authenticated;

-- ================================================================ starter cost codes on a new installation
INSERT INTO public.cost_codes (code, group_code, work_type_code, item_code, name, cost_type)
SELECT c, split_part(c, '.', 1), split_part(c, '.', 2), split_part(c, '.', 3), n, t FROM (VALUES
  ('01.01.001','Site clearing','subcontract'),('01.01.002','Excavation and earthwork','subcontract'),('01.01.003','Backfilling and compaction','subcontract'),('01.02.001','PCC','material'),('01.02.002','RCC concrete','material'),('01.02.003','Reinforcement steel','material'),('01.02.004','Formwork and shuttering','subcontract'),('01.03.001','Blockwork and brickwork','labor'),('01.03.002','Structural steelwork','subcontract'),
  ('02.01.001','Plastering','labor'),('02.01.002','Waterproofing','subcontract'),('02.02.001','Flooring and tiling','subcontract'),('02.02.002','Painting','subcontract'),('02.03.001','Doors and windows','material'),('02.03.002','False ceiling','subcontract'),('02.04.001','Facade and glazing','subcontract'),
  ('03.01.001','Electrical works','subcontract'),('03.02.001','Plumbing and sanitary','subcontract'),('03.03.001','Fire fighting','subcontract'),('03.04.001','Lifts','subcontract'),('03.05.001','Air conditioning','subcontract'),('04.01.001','Roads and paving','subcontract'),('04.01.002','Landscaping','subcontract'),('04.02.001','Drainage and external services','subcontract'),
  ('05.01.001','General labour','labor'),('05.02.001','Machinery hire','equipment'),('05.02.002','Fuel','equipment'),('05.03.001','Small tools and consumables','material'),('06.01.001','Site staff salaries','overhead'),('06.01.002','Site office and utilities','overhead'),('06.02.001','Insurance and permits','overhead'),('06.03.001','Contingency','overhead')) v(c, n, t)
WHERE NOT EXISTS (SELECT 1 FROM public.cost_codes) ON CONFLICT (code) DO NOTHING;
SELECT public.fn_unallocated_code();

-- ================================================================ document workflow
CREATE OR REPLACE FUNCTION public.fn_doc_start() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NEW.status <> 'draft' THEN RAISE EXCEPTION 'New documents start as a draft and need approval' USING ERRCODE = '42501'; END IF;
    NEW.created_by := auth.uid(); NEW.approved_by := NULL;
  END IF;
  RETURN NEW;
END $$;

/* Would this order take any cost code above its budget? */
CREATE OR REPLACE FUNCTION public.fn_order_overruns(p_po uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM (SELECT project_id, cost_code_id, sum(line_total - coalesce(gst_amount, 0)) t FROM po_items WHERE po_id = p_po GROUP BY 1, 2) i JOIN budget_lines b USING (project_id, cost_code_id)
    WHERE i.t + coalesce((SELECT sum(l.amount - l.gst_amount) FROM cost_ledger l WHERE l.project_id = i.project_id AND l.cost_code_id = i.cost_code_id AND (l.entry_type = 'committed' OR l.reverses = 'committed')), 0) > b.budget_amount)
$$;

CREATE OR REPLACE FUNCTION public.fn_enforce_doc_workflow() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  meta text[] := ARRAY['status','approved_by','updated_at','payment_status'];
  n jsonb := to_jsonb(NEW); o jsonb := to_jsonb(OLD); uid uuid := auth.uid(); kind text; amt numeric; need text[]; all_sign boolean := true; missing text[]; other numeric; lim numeric; r record;
BEGIN
  IF OLD.status = 'posted' AND (NEW.status NOT IN ('posted','reversed') OR (n - meta) IS DISTINCT FROM (o - meta)) THEN RAISE EXCEPTION 'Posted documents are immutable and cannot be edited'; END IF;
  IF OLD.status <> 'draft' AND (n - meta) IS DISTINCT FROM (o - meta) THEN RAISE EXCEPTION 'This is locked because it has been submitted. Send it back to draft to change it.'; END IF;

  IF OLD.status <> NEW.status THEN
    IF OLD.status IN ('cancelled','reversed') THEN RAISE EXCEPTION 'Cannot transition from terminal status %', OLD.status;
    ELSIF OLD.status = 'draft' AND NEW.status NOT IN ('submitted','cancelled') THEN RAISE EXCEPTION 'Invalid transition from draft to %', NEW.status;
    ELSIF OLD.status = 'submitted' AND NEW.status NOT IN ('approved','draft','cancelled') THEN RAISE EXCEPTION 'Invalid transition from submitted to %', NEW.status;
    ELSIF OLD.status = 'approved' AND NEW.status NOT IN ('posted','cancelled') THEN RAISE EXCEPTION 'Invalid transition from approved to %', NEW.status;
    END IF;

    -- quantities and amounts must agree with the order, contract or receipts
    IF NEW.status IN ('submitted','approved','posted') THEN
      IF TG_TABLE_NAME = 'goods_receipts' THEN
        PERFORM 1 FROM po_headers WHERE id = (n->>'po_id')::uuid FOR UPDATE;
        FOR r IN SELECT p.description, p.quantity ordered, sum(g.quantity_received) FILTER (WHERE g.grn_id = NEW.id) now, coalesce(sum(g.quantity_received) FILTER (WHERE g.grn_id <> NEW.id AND h.status = 'posted'), 0) before
          FROM po_items p JOIN grn_items g ON g.po_item_id = p.id JOIN goods_receipts h ON h.id = g.grn_id WHERE p.po_id = (n->>'po_id')::uuid GROUP BY p.id, p.description, p.quantity LOOP
          IF r.now + r.before > r.ordered THEN RAISE EXCEPTION '%: % received, only % left on the order', r.description, r.now, greatest(0, r.ordered - r.before); END IF;
        END LOOP;
      ELSIF TG_TABLE_NAME = 'vendor_bills' THEN
        SELECT total_amount, status INTO r FROM po_headers WHERE id = (n->>'po_id')::uuid FOR UPDATE;
        IF r.status <> 'posted' THEN RAISE EXCEPTION 'The order for this bill is not posted'; END IF;
        SELECT coalesce(sum(total_amount), 0) INTO other FROM vendor_bills WHERE po_id = (n->>'po_id')::uuid AND id <> NEW.id AND status IN ('submitted','approved','posted');
        IF other + (n->>'total_amount')::numeric > r.total_amount + 1 THEN RAISE EXCEPTION 'This bill takes the total above the order value. Only % is left to bill.', greatest(0, r.total_amount - other); END IF;
      ELSIF TG_TABLE_NAME = 'payment_certificates' THEN
        SELECT s.contract_value + coalesce((SELECT sum(amount) FROM variations v WHERE v.subcontract_id = s.id AND v.status = 'posted'), 0) INTO lim FROM subcontracts s WHERE s.id = (n->>'subcontract_id')::uuid FOR UPDATE OF s;
        SELECT coalesce(sum(gross_amount), 0) INTO other FROM payment_certificates WHERE subcontract_id = (n->>'subcontract_id')::uuid AND id <> NEW.id AND status IN ('submitted','approved','posted');
        IF other + (n->>'gross_amount')::numeric > lim + 1 THEN RAISE EXCEPTION 'This takes the certified total above the contract value. Only % is left.', greatest(0, lim - other); END IF;
      END IF;
    END IF;

    IF NEW.status = 'approved' THEN
      IF uid IS NOT NULL THEN NEW.approved_by := uid; END IF;
      IF NEW.created_by IS NOT NULL AND NEW.approved_by = NEW.created_by THEN RAISE EXCEPTION 'Segregation of duties violation: creator cannot approve own document'; END IF;
      IF uid IS NOT NULL THEN
        CASE TG_TABLE_NAME
          WHEN 'po_headers' THEN kind := 'PO'; amt := (n->>'total_amount')::numeric; WHEN 'subcontracts' THEN kind := 'PO'; amt := (n->>'contract_value')::numeric;
          WHEN 'purchase_requisitions' THEN kind := 'PR'; amt := (n->>'total_amount')::numeric; WHEN 'vendor_bills' THEN kind := 'PAYMENT'; amt := (n->>'total_amount')::numeric;
          WHEN 'payment_certificates' THEN kind := 'PAYMENT'; amt := (n->>'net_payable')::numeric; WHEN 'variations' THEN kind := 'VARIATION'; amt := abs((n->>'amount')::numeric);
          WHEN 'client_invoices' THEN kind := 'INVOICE'; amt := (n->>'gross_amount')::numeric; ELSE kind := NULL;
        END CASE;
        IF kind IS NOT NULL THEN need := public.fn_get_required_approvers(kind, amt, TG_TABLE_NAME = 'po_headers' AND public.fn_order_overruns(NEW.id));
        ELSE all_sign := false; need := CASE TG_TABLE_NAME WHEN 'goods_receipts' THEN ARRAY['PROJECT_MANAGER','PURCHASE_HEAD','ENGINEER','DIRECTOR','MD'] WHEN 'stock_transfers' THEN ARRAY['PROJECT_MANAGER','PURCHASE_HEAD','ENGINEER','DIRECTOR','MD'] ELSE ARRAY['PROJECT_MANAGER','QS','DIRECTOR','MD'] END; END IF;
        missing := public.fn_sign(TG_TABLE_NAME, NEW.id, NEW.project_id, need, all_sign);
        IF cardinality(missing) > 0 THEN NEW.status := 'submitted'; NEW.approved_by := NULL; END IF;
      END IF;
    ELSIF NEW.status IN ('draft','cancelled') THEN
      NEW.approved_by := NULL; UPDATE document_approvals SET is_void = true WHERE doc_table = TG_TABLE_NAME AND doc_id = NEW.id;
    ELSIF NEW.status IN ('posted','reversed') AND uid IS NOT NULL THEN
      IF TG_TABLE_NAME IN ('goods_receipts','stock_transfers','daily_site_reports','measurement_sheets') AND NEW.status = 'posted' THEN
        IF NOT public.fn_role_in('PROJECT_MANAGER','ENGINEER','QS','PURCHASE_HEAD','ACCOUNTS_HEAD','DIRECTOR','MD') THEN RAISE EXCEPTION 'Your role cannot post this' USING ERRCODE = '42501'; END IF;
      ELSIF NOT public.fn_role_in('PROJECT_MANAGER','QS','PURCHASE_HEAD','ACCOUNTS_HEAD','DIRECTOR','MD') THEN RAISE EXCEPTION 'Your role cannot post or reverse this' USING ERRCODE = '42501'; END IF;
    END IF;

    IF NEW.status = 'reversed' THEN
      IF TG_TABLE_NAME = 'po_headers' AND (EXISTS (SELECT 1 FROM goods_receipts WHERE po_id = NEW.id AND status = 'posted') OR EXISTS (SELECT 1 FROM vendor_bills WHERE po_id = NEW.id AND status IN ('submitted','approved','posted'))) THEN RAISE EXCEPTION 'Goods or bills are linked to this order. Reverse those first.';
      ELSIF TG_TABLE_NAME = 'goods_receipts' AND EXISTS (SELECT 1 FROM vendor_bills WHERE po_id = (n->>'po_id')::uuid AND status IN ('submitted','approved','posted')) THEN RAISE EXCEPTION 'A bill is linked to this order. Reverse the bill first.';
      ELSIF TG_TABLE_NAME = 'client_invoices' AND EXISTS (SELECT 1 FROM client_receipts WHERE invoice_id = NEW.id) THEN RAISE EXCEPTION 'Money has been received against this invoice. Remove the receipt first.'; END IF;
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.fn_doc_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND pg_trigger_depth() = 1 AND OLD.status NOT IN ('draft','cancelled') THEN RAISE EXCEPTION 'Only a draft can be deleted'; END IF;
  RETURN OLD;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['boq_versions','purchase_requisitions','po_headers','goods_receipts','vendor_bills','daily_site_reports','subcontracts','measurement_sheets','payment_certificates','variations','stock_transfers','client_invoices'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_start_%s ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_start_%s BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_doc_start()', t, t);
    EXECUTE format('DROP TRIGGER IF EXISTS trg_nodelete_%s ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_nodelete_%s BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_doc_no_delete()', t, t);
  END LOOP;
END $$;

/* Lines can change only while their document is a draft. */
CREATE OR REPLACE FUNCTION public.fn_lock_lines() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s text; j jsonb := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
BEGIN
  EXECUTE format('SELECT status FROM public.%I WHERE id = $1', TG_ARGV[0]) INTO s USING (j->>TG_ARGV[1])::uuid;
  IF s IS NOT NULL AND s <> 'draft' THEN RAISE EXCEPTION 'This is locked because it has been submitted. Send it back to draft to change it.'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
DO $$ DECLARE a text[]; BEGIN
  FOREACH a SLICE 1 IN ARRAY ARRAY[['pr_items','purchase_requisitions','pr_id'],['po_items','po_headers','po_id'],['grn_items','goods_receipts','grn_id'],['boq_items','boq_versions','boq_version_id'],['site_report_progress','daily_site_reports','site_report_id']] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_lock_%s ON public.%I', a[1], a[1]);
    EXECUTE format('CREATE TRIGGER trg_lock_%s BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_lock_lines(%L, %L)', a[1], a[1], a[2], a[3]);
  END LOOP;
END $$;

-- ================================================================ posting to cost and stock
CREATE OR REPLACE FUNCTION public.fn_post_po_to_cost_ledger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.status = NEW.status THEN RETURN NEW; END IF;
  IF NEW.status = 'posted' THEN
    INSERT INTO cost_ledger (project_id, cost_code_id, entry_type, amount, gst_amount, currency, source_table, source_id, created_by)
    SELECT NEW.project_id, cost_code_id, 'committed', sum(line_total), sum(gst_amount), NEW.currency, 'po_headers', NEW.id, auth.uid() FROM po_items WHERE po_id = NEW.id GROUP BY cost_code_id;
  ELSIF NEW.status = 'reversed' THEN PERFORM fn_unpost_cost('committed', 'po_headers', NEW.id); END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.fn_post_vendor_bill_to_cost_ledger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c uuid[]; w numeric[];
BEGIN
  IF OLD.status = NEW.status THEN RETURN NEW; END IF;
  IF NEW.status = 'posted' THEN
    SELECT array_agg(cost_code_id), array_agg(line_total) INTO c, w FROM po_items WHERE po_id = NEW.po_id;
    PERFORM fn_post_cost(NEW.project_id, 'actual', NEW.total_amount, NEW.gst_amount, c, w, 'vendor_bills', NEW.id);
  ELSIF NEW.status = 'reversed' THEN PERFORM fn_unpost_cost('actual', 'vendor_bills', NEW.id); END IF;
  RETURN NEW;
END $$;
/* Work done is a cost even while part of the money is held back, so retention and TDS are included. */
CREATE OR REPLACE FUNCTION public.fn_post_ipc_to_cost_ledger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c uuid[]; w numeric[];
BEGIN
  IF OLD.status = NEW.status THEN RETURN NEW; END IF;
  IF NEW.status = 'posted' THEN
    SELECT array_agg(cost_code_id), array_agg(amount) INTO c, w FROM measurement_sheets WHERE subcontract_id = NEW.subcontract_id AND status = 'posted';
    IF c IS NULL THEN SELECT array_agg(cost_code_id), array_agg(amount) INTO c, w FROM (SELECT cost_code_id, amount FROM measurement_sheets WHERE subcontract_id = NEW.subcontract_id AND status NOT IN ('cancelled','reversed') ORDER BY created_at DESC LIMIT 1) m; END IF;
    PERFORM fn_post_cost(NEW.project_id, 'actual', NEW.gross_amount + NEW.gst_amount, NEW.gst_amount, c, w, 'payment_certificates', NEW.id);
  ELSIF NEW.status = 'reversed' THEN PERFORM fn_unpost_cost('actual', 'payment_certificates', NEW.id); END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.fn_post_grn_to_stock_ledger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s uuid;
BEGIN
  IF OLD.status = NEW.status THEN RETURN NEW; END IF;
  IF NEW.status = 'posted' THEN
    SELECT id INTO s FROM stores WHERE project_id = NEW.project_id ORDER BY created_at LIMIT 1;
    IF s IS NULL THEN INSERT INTO stores (project_id, name, created_by) VALUES (NEW.project_id, 'Main store', auth.uid()) RETURNING id INTO s; END IF;
    INSERT INTO stock_ledger (project_id, store_id, cost_code_id, item_name, unit, tx_type, quantity, unit_rate, reference_id, created_by)
    SELECT NEW.project_id, s, g.cost_code_id, p.description, p.unit, 'receipt', g.quantity_received, p.unit_rate, NEW.id, auth.uid() FROM grn_items g JOIN po_items p ON p.id = g.po_item_id WHERE g.grn_id = NEW.id;
  ELSIF NEW.status = 'reversed' THEN
    INSERT INTO stock_ledger (project_id, store_id, cost_code_id, item_name, unit, tx_type, quantity, unit_rate, reference_id, created_by)
    SELECT project_id, store_id, cost_code_id, item_name, unit, 'reversal', -quantity, unit_rate, NEW.id, auth.uid() FROM stock_ledger WHERE reference_id = NEW.id AND tx_type = 'receipt';
  END IF;
  RETURN NEW;
END $$;
/* A posted transfer moves stock between two stores. */
CREATE OR REPLACE FUNCTION public.fn_post_transfer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE bal numeric; sgn integer := CASE WHEN NEW.status = 'posted' THEN 1 ELSE -1 END; src uuid := CASE WHEN NEW.status = 'posted' THEN NEW.from_store_id ELSE NEW.to_store_id END;
BEGIN
  IF OLD.status = NEW.status OR NEW.status NOT IN ('posted','reversed') OR EXISTS (SELECT 1 FROM stock_ledger WHERE reference_id = NEW.id AND tx_type = CASE WHEN sgn = 1 THEN 'issue' ELSE 'reversal' END) THEN RETURN NEW; END IF;
  SELECT coalesce(sum(quantity), 0) INTO bal FROM stock_ledger WHERE store_id = src AND lower(item_name) = lower(NEW.item_name) AND unit = NEW.unit;
  IF bal < NEW.quantity THEN RAISE EXCEPTION 'Only % % of % is in that store', bal, NEW.unit, NEW.item_name; END IF;
  INSERT INTO stock_ledger (project_id, store_id, item_name, unit, tx_type, quantity, reference_id, created_by) VALUES
    (NEW.project_id, NEW.from_store_id, NEW.item_name, NEW.unit, CASE WHEN sgn = 1 THEN 'issue' ELSE 'reversal' END, -sgn * NEW.quantity, NEW.id, auth.uid()),
    (NEW.project_id, NEW.to_store_id, NEW.item_name, NEW.unit, CASE WHEN sgn = 1 THEN 'receipt' ELSE 'reversal' END, sgn * NEW.quantity, NEW.id, auth.uid());
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_post_transfer ON public.stock_transfers;
CREATE TRIGGER trg_post_transfer AFTER UPDATE ON public.stock_transfers FOR EACH ROW EXECUTE FUNCTION public.fn_post_transfer();
/* Stock can never go below zero. */
CREATE OR REPLACE FUNCTION public.fn_stock_not_negative() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE bal numeric;
BEGIN
  IF NEW.quantity >= 0 THEN RETURN NEW; END IF;
  PERFORM 1 FROM stores WHERE id = NEW.store_id FOR UPDATE;
  SELECT coalesce(sum(quantity), 0) INTO bal FROM stock_ledger WHERE store_id = NEW.store_id AND lower(item_name) = lower(NEW.item_name) AND unit = NEW.unit;
  IF bal + NEW.quantity < 0 THEN RAISE EXCEPTION 'Only % % of % is in this store', bal, NEW.unit, NEW.item_name; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_stock_not_negative ON public.stock_ledger;
CREATE TRIGGER trg_stock_not_negative BEFORE INSERT ON public.stock_ledger FOR EACH ROW EXECUTE FUNCTION public.fn_stock_not_negative();

/* Project "Spent" is worked out from the ledger, never typed over it. */
CREATE OR REPLACE FUNCTION public.fn_project_spent() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE projects SET spent = (SELECT coalesce(sum(amount), 0) FROM cost_ledger WHERE project_id = NEW.project_id AND (entry_type = 'actual' OR reverses = 'actual')) WHERE id = NEW.project_id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_project_spent ON public.cost_ledger;
CREATE TRIGGER trg_project_spent AFTER INSERT ON public.cost_ledger FOR EACH ROW EXECUTE FUNCTION public.fn_project_spent();
CREATE OR REPLACE FUNCTION public.fn_keep_spent() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF pg_trigger_depth() = 1 AND NEW.spent IS DISTINCT FROM OLD.spent AND EXISTS (SELECT 1 FROM cost_ledger WHERE project_id = NEW.id) THEN NEW.spent := OLD.spent; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_keep_spent ON public.projects;
CREATE TRIGGER trg_keep_spent BEFORE UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.fn_keep_spent();

-- ================================================================ orders made on the Procurement page
ALTER TABLE public.purchase_orders ADD COLUMN IF NOT EXISTS created_by uuid DEFAULT auth.uid(), ADD COLUMN IF NOT EXISTS approved_by uuid, ADD COLUMN IF NOT EXISTS cost_code_id uuid REFERENCES public.cost_codes(id);
CREATE OR REPLACE FUNCTION public.fn_po_lines_core(p jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$ SELECT coalesce(jsonb_agg(x - 'received'), '[]') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p) = 'array' THEN p ELSE '[]' END) x $$;
CREATE OR REPLACE FUNCTION public.fn_purchase_order_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); live text[] := ARRAY['Approved','Ordered','Partially Received','Received','Paid']; need text[]; missing text[]; skip text[] := ARRAY['status','approved_by','expected_delivery','line_items']; steps integer; allowed text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF uid IS NOT NULL THEN
      NEW.created_by := uid; NEW.approved_by := NULL;
      IF NEW.status <> ALL (ARRAY['Draft','Pending Approval']) THEN
        IF NOT public.fn_admin_may_override() THEN RAISE EXCEPTION 'New orders start as a draft and need approval' USING ERRCODE = '42501'; END IF;
        NEW.approved_by := uid;
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF uid IS NULL THEN RETURN NEW; END IF;
  IF OLD.status <> ALL (ARRAY['Draft','Pending Approval']) AND ((to_jsonb(NEW) - skip) IS DISTINCT FROM (to_jsonb(OLD) - skip) OR fn_po_lines_core(NEW.line_items) IS DISTINCT FROM fn_po_lines_core(OLD.line_items)) THEN RAISE EXCEPTION 'This order is approved, so its items and amounts are locked. Cancel it and make a new one.'; END IF;
  IF OLD.status = 'Pending Approval' AND NEW.status IN ('Pending Approval','Approved') AND ((to_jsonb(NEW) - skip) IS DISTINCT FROM (to_jsonb(OLD) - skip) OR NEW.line_items IS DISTINCT FROM OLD.line_items) THEN RAISE EXCEPTION 'This order is waiting for approval. Send it back to draft to change it.'; END IF;
  IF OLD.status = NEW.status THEN RETURN NEW; END IF;
  allowed := CASE OLD.status WHEN 'Draft' THEN ARRAY['Pending Approval','Cancelled'] WHEN 'Pending Approval' THEN ARRAY['Approved','Draft','Cancelled'] WHEN 'Approved' THEN ARRAY['Ordered','Cancelled'] WHEN 'Ordered' THEN ARRAY['Partially Received','Received','Cancelled'] WHEN 'Partially Received' THEN ARRAY['Received','Cancelled'] WHEN 'Received' THEN ARRAY['Paid','Cancelled'] WHEN 'Paid' THEN ARRAY['Cancelled'] ELSE ARRAY[]::text[] END;
  IF NOT (NEW.status = ANY (allowed)) THEN RAISE EXCEPTION 'An order cannot go from % to %', OLD.status, NEW.status; END IF;
  IF NEW.status = 'Approved' THEN
    IF OLD.created_by = uid THEN RAISE EXCEPTION 'Segregation of duties violation: creator cannot approve own document'; END IF;
    SELECT count(*) INTO steps FROM approval_workflows WHERE module = 'PROCUREMENT' AND approver_type = 'ROLE';
    IF steps > 0 THEN SELECT array_agg(approver_value ORDER BY step_order) INTO need FROM approval_workflows WHERE module = 'PROCUREMENT' AND approver_type = 'ROLE';
    ELSE need := public.fn_get_required_approvers('PO', NEW.total_amount, false); END IF;
    missing := public.fn_sign('purchase_orders', NEW.id, NEW.project_id, need, true);
    IF cardinality(missing) > 0 THEN NEW.status := 'Pending Approval'; ELSE NEW.approved_by := uid; END IF;
  ELSIF NEW.status IN ('Draft','Cancelled') THEN
    IF OLD.status = 'Paid' AND NOT public.fn_role_in('ACCOUNTS_HEAD') THEN RAISE EXCEPTION 'Only accounts or an administrator can void a paid order' USING ERRCODE = '42501'; END IF;
    UPDATE document_approvals SET is_void = true WHERE doc_table = 'purchase_orders' AND doc_id = NEW.id; NEW.approved_by := NULL;
  ELSIF NEW.status = 'Paid' AND NOT public.fn_role_in('ACCOUNTS_HEAD','PROJECT_MANAGER','DIRECTOR','MD') THEN RAISE EXCEPTION 'Your role cannot mark orders as paid' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_purchase_order_rules ON public.purchase_orders;
CREATE TRIGGER trg_purchase_order_rules BEFORE INSERT OR UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.fn_purchase_order_rules();

CREATE OR REPLACE FUNCTION public.fn_material_status(p_stock numeric, p_level numeric) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN coalesce(p_stock, 0) <= 0 THEN 'Out of Stock' WHEN p_stock <= coalesce(p_level, 0) THEN 'Low Stock' ELSE 'Healthy' END $$;
CREATE OR REPLACE FUNCTION public.fn_set_material_status() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.status := public.fn_material_status(NEW.current_stock, NEW.reorder_level); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS trg_material_status ON public.materials;
CREATE TRIGGER trg_material_status BEFORE INSERT OR UPDATE ON public.materials FOR EACH ROW EXECUTE FUNCTION public.fn_set_material_status();

CREATE OR REPLACE FUNCTION public.fn_purchase_order_effects() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE live text[] := ARRAY['Approved','Ordered','Partially Received','Received','Paid']; took text[] := ARRAY['Received','Paid']; was text := CASE WHEN TG_OP = 'UPDATE' THEN OLD.status ELSE 'Draft' END; c uuid[]; w numeric[]; r record; q numeric;
BEGIN
  IF NEW.project_id IS NOT NULL THEN
    SELECT array_agg(coalesce(nullif(x->>'cost_code_id', '')::uuid, NEW.cost_code_id)), array_agg(coalesce(nullif(x->>'quantity', '')::numeric, 0) * coalesce(nullif(x->>'unit_price', '')::numeric, 0)) INTO c, w FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.line_items) = 'array' THEN NEW.line_items ELSE '[]' END) x;
    IF c IS NULL THEN c := ARRAY[NEW.cost_code_id]; w := ARRAY[1]; END IF;
    IF NEW.status = ANY (live) AND NOT was = ANY (live) THEN PERFORM fn_post_cost(NEW.project_id, 'committed', NEW.total_amount, NEW.tax_amount, c, w, 'purchase_orders', NEW.id);
    ELSIF was = ANY (live) AND NOT NEW.status = ANY (live) THEN PERFORM fn_unpost_cost('committed', 'purchase_orders', NEW.id); END IF;
    IF NEW.status = ANY (took) AND NOT was = ANY (took) THEN PERFORM fn_post_cost(NEW.project_id, 'actual', NEW.total_amount, NEW.tax_amount, c, w, 'purchase_orders', NEW.id);
    ELSIF was = ANY (took) AND NOT NEW.status = ANY (took) THEN PERFORM fn_unpost_cost('actual', 'purchase_orders', NEW.id); END IF;
  END IF;
  IF NEW.status IN ('Partially Received','Received','Paid') OR was IN ('Partially Received','Received','Paid') THEN
    FOR r IN SELECT n.x, coalesce(o.x, '{}') y FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.line_items) = 'array' THEN NEW.line_items ELSE '[]' END) WITH ORDINALITY n(x, i) LEFT JOIN jsonb_array_elements(CASE WHEN TG_OP = 'UPDATE' AND jsonb_typeof(OLD.line_items) = 'array' THEN OLD.line_items ELSE '[]' END) WITH ORDINALITY o(x, i) USING (i) LOOP
      q := CASE WHEN NEW.status = ANY (took) THEN coalesce(nullif(r.x->>'quantity', '')::numeric, 0) WHEN NEW.status = 'Partially Received' THEN least(coalesce(nullif(r.x->>'received', '')::numeric, 0), coalesce(nullif(r.x->>'quantity', '')::numeric, 0)) ELSE 0 END
         - CASE WHEN was = ANY (took) THEN coalesce(nullif(r.y->>'quantity', '')::numeric, 0) WHEN was = 'Partially Received' THEN least(coalesce(nullif(r.y->>'received', '')::numeric, 0), coalesce(nullif(r.y->>'quantity', '')::numeric, 0)) ELSE 0 END;
      IF q = 0 OR trim(coalesce(r.x->>'description', '')) = '' THEN CONTINUE; END IF;
      UPDATE materials SET current_stock = greatest(0, coalesce(current_stock, 0) + q) WHERE id = coalesce(nullif(r.x->>'material_id', '')::uuid, (SELECT id FROM materials WHERE lower(trim(item_name)) = lower(trim(r.x->>'description')) ORDER BY created_at LIMIT 1));
      IF NOT FOUND AND q > 0 THEN INSERT INTO materials (item_name, category, current_stock, unit, reorder_level) VALUES (trim(r.x->>'description'), 'Purchased', q, coalesce(nullif(r.x->>'unit', ''), 'nos'), 0); END IF;
    END LOOP;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_purchase_order_effects ON public.purchase_orders;
CREATE TRIGGER trg_purchase_order_effects AFTER INSERT OR UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.fn_purchase_order_effects();

-- ================================================================ step-by-step approval for leave and expenses
CREATE OR REPLACE FUNCTION public.fn_step_ok(p_module text, p_step integer, p_requester uuid, p_project uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s record;
BEGIN
  IF public.is_admin_user() THEN RETURN true; END IF;
  SELECT * INTO s FROM approval_workflows WHERE module = p_module ORDER BY step_order OFFSET greatest(p_step, 1) - 1 LIMIT 1;
  IF NOT FOUND THEN
    IF p_module = 'LEAVE' THEN RETURN public.fn_role_in('HR_MANAGER') OR public.fn_manages(p_requester); END IF;
    RETURN public.fn_role_in('ACCOUNTS_HEAD','DIRECTOR','MD') OR (public.fn_role_in('PROJECT_MANAGER') AND (p_project IS NULL OR public.fn_sees_project(p_project)));
  END IF;
  RETURN coalesce(CASE s.approver_type
    WHEN 'ROLE' THEN public.fn_norm_role(s.approver_value) = public.fn_my_role()
    WHEN 'USER' THEN EXISTS (SELECT 1 FROM app_users u WHERE u.auth_id = auth.uid() AND s.approver_value IN (u.id::text, u.employee_id::text, u.auth_id::text))
    WHEN 'DIRECT_MANAGER' THEN public.fn_manages(p_requester)
    WHEN 'PROJECT_MANAGER' THEN EXISTS (SELECT 1 FROM projects WHERE id = p_project AND manager_id = public.fn_my_employee()) END, false);
END $$;
/* Records one step. Returns true when it was the last one. */
CREATE OR REPLACE FUNCTION public.fn_take_step(p_module text, p_table text, p_id uuid, p_step integer, p_requester uuid, p_project uuid, p_decision text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_requester = public.fn_my_employee() THEN RAISE EXCEPTION 'You cannot approve your own request' USING ERRCODE = '42501'; END IF;
  IF NOT public.fn_step_ok(p_module, p_step, p_requester, p_project) THEN RAISE EXCEPTION 'It is not your turn to approve this request' USING ERRCODE = '42501'; END IF;
  IF p_decision = 'approved' AND EXISTS (SELECT 1 FROM document_approvals WHERE doc_table = p_table AND doc_id = p_id AND signed_by = auth.uid() AND NOT is_void) THEN RAISE EXCEPTION 'You approved the earlier step. A different person must approve this one.' USING ERRCODE = '42501'; END IF;
  INSERT INTO document_approvals (doc_table, doc_id, project_id, step, role, decision, is_override, signed_by) VALUES (p_table, p_id, p_project, p_step, public.fn_my_role(), p_decision, public.is_admin_user(), auth.uid());
  RETURN p_decision = 'rejected' OR p_step >= (SELECT count(*) FROM approval_workflows WHERE module = p_module);
END $$;
REVOKE ALL ON FUNCTION public.fn_take_step(text,text,uuid,integer,uuid,uuid,text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_leave_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.end_date < NEW.start_date THEN RAISE EXCEPTION 'The last day is before the first day'; END IF;
  IF NEW.status IN ('Pending','Approved') AND (TG_OP = 'INSERT' OR NEW.start_date <> OLD.start_date OR NEW.end_date <> OLD.end_date) AND EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = NEW.employee_id AND l.id <> NEW.id AND l.status IN ('Pending','Approved') AND l.start_date <= NEW.end_date AND l.end_date >= NEW.start_date) THEN RAISE EXCEPTION 'There is already a leave request for some of these dates'; END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN NEW.status := 'Pending'; NEW.current_approval_step := 1; NEW.approved_by := NULL; RETURN NEW; END IF;
  IF NEW.status = OLD.status THEN
    IF NEW.current_approval_step IS DISTINCT FROM OLD.current_approval_step OR NEW.approved_by IS DISTINCT FROM OLD.approved_by THEN RAISE EXCEPTION 'Use Approve or Reject to move this request' USING ERRCODE = '42501'; END IF;
    IF OLD.status <> 'Pending' THEN RAISE EXCEPTION 'This request is already decided'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.status = 'Cancelled' AND (OLD.employee_id = public.fn_my_employee() OR public.fn_role_in('HR_MANAGER')) THEN RETURN NEW; END IF;
  IF OLD.status <> 'Pending' OR NEW.status NOT IN ('Approved','Rejected') THEN RAISE EXCEPTION 'This request is already decided'; END IF;
  NEW.employee_id := OLD.employee_id; NEW.start_date := OLD.start_date; NEW.end_date := OLD.end_date; NEW.leave_type := OLD.leave_type; NEW.current_approval_step := OLD.current_approval_step;
  IF NOT public.fn_take_step('LEAVE', 'leave_requests', OLD.id, coalesce(OLD.current_approval_step, 1), OLD.employee_id, NULL, lower(NEW.status)) THEN NEW.status := 'Pending'; NEW.current_approval_step := coalesce(OLD.current_approval_step, 1) + 1; END IF;
  NEW.approved_by := public.fn_my_employee();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_leave_rules ON public.leave_requests;
CREATE TRIGGER trg_leave_rules BEFORE INSERT OR UPDATE ON public.leave_requests FOR EACH ROW EXECUTE FUNCTION public.fn_leave_rules();

/* Approved days leave the balance; cancelled or deleted approvals give them back. */
CREATE OR REPLACE FUNCTION public.fn_leave_balance() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d integer := OLD.end_date - OLD.start_date + 1; t text := lower(OLD.leave_type);
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = OLD.status THEN RETURN NULL; END IF;
  IF TG_OP = 'DELETE' OR OLD.status = 'Approved' THEN IF OLD.status <> 'Approved' THEN RETURN NULL; END IF; d := -d; ELSIF NEW.status <> 'Approved' THEN RETURN NULL; END IF;
  UPDATE leave_balances SET annual_used = CASE WHEN t LIKE '%annual%' THEN greatest(0, annual_used + d) ELSE annual_used END, sick_used = CASE WHEN t LIKE '%sick%' THEN greatest(0, sick_used + d) ELSE sick_used END, casual_used = CASE WHEN t LIKE '%casual%' THEN greatest(0, casual_used + d) ELSE casual_used END
  WHERE employee_id = OLD.employee_id AND year = extract(year FROM OLD.start_date);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_leave_balance ON public.leave_requests;
CREATE TRIGGER trg_leave_balance AFTER UPDATE OR DELETE ON public.leave_requests FOR EACH ROW EXECUTE FUNCTION public.fn_leave_balance();

ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS current_approval_step integer NOT NULL DEFAULT 1, ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.employees(id), ADD COLUMN IF NOT EXISTS cost_code_id uuid REFERENCES public.cost_codes(id);
CREATE OR REPLACE FUNCTION public.fn_expense_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE meta text[] := ARRAY['status','current_approval_step','approved_by'];
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN NEW.status := 'Pending'; NEW.current_approval_step := 1; NEW.approved_by := NULL; NEW.submitted_by := coalesce(NEW.submitted_by, public.fn_my_employee()); RETURN NEW; END IF;
  IF (to_jsonb(NEW) - meta) IS DISTINCT FROM (to_jsonb(OLD) - meta) AND OLD.status NOT IN ('Pending','Rejected') THEN RAISE EXCEPTION 'This expense is approved, so it cannot be edited'; END IF;
  IF NEW.status = OLD.status THEN NEW.current_approval_step := OLD.current_approval_step; NEW.approved_by := OLD.approved_by; RETURN NEW; END IF;
  IF OLD.status = 'Pending' AND NEW.status IN ('Approved','Rejected') THEN
    NEW.amount := OLD.amount; NEW.submitted_by := OLD.submitted_by; NEW.project_id := OLD.project_id;
    IF NOT public.fn_take_step('EXPENSE', 'expenses', OLD.id, OLD.current_approval_step, OLD.submitted_by, OLD.project_id, lower(NEW.status)) THEN NEW.status := 'Pending'; NEW.current_approval_step := OLD.current_approval_step + 1; END IF;
    NEW.approved_by := public.fn_my_employee();
  ELSIF OLD.status = 'Rejected' AND NEW.status = 'Pending' THEN NEW.current_approval_step := 1; NEW.approved_by := NULL; UPDATE document_approvals SET is_void = true WHERE doc_table = 'expenses' AND doc_id = OLD.id;
  ELSIF OLD.status = 'Approved' AND NEW.status IN ('Paid','Rejected') OR OLD.status = 'Paid' AND NEW.status = 'Approved' THEN
    IF NOT public.fn_role_in('ACCOUNTS_HEAD') THEN RAISE EXCEPTION 'Only accounts or an administrator can do this' USING ERRCODE = '42501'; END IF;
  ELSE RAISE EXCEPTION 'An expense cannot go from % to %', OLD.status, NEW.status; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_expense_rules ON public.expenses;
CREATE TRIGGER trg_expense_rules BEFORE INSERT OR UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.fn_expense_rules();
CREATE OR REPLACE FUNCTION public.fn_expense_effects() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE now_on boolean := NEW.status IN ('Approved','Paid'); was_on boolean := TG_OP = 'UPDATE' AND OLD.status IN ('Approved','Paid');
BEGIN
  IF NEW.project_id IS NULL OR now_on = was_on THEN RETURN NULL; END IF;
  IF now_on THEN PERFORM fn_post_cost(NEW.project_id, 'actual', NEW.amount, 0, ARRAY[NEW.cost_code_id], ARRAY[1::numeric], 'expenses', NEW.id); ELSE PERFORM fn_unpost_cost('actual', 'expenses', NEW.id); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_expense_effects ON public.expenses;
CREATE TRIGGER trg_expense_effects AFTER INSERT OR UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.fn_expense_effects();

-- ================================================================ money received from clients
ALTER TABLE public.client_receipts ADD COLUMN IF NOT EXISTS receipt_type text NOT NULL DEFAULT 'payment' CHECK (receipt_type IN ('payment','retention'));
CREATE OR REPLACE FUNCTION public.fn_receipt_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i record; got numeric; lim numeric;
BEGIN
  SELECT * INTO i FROM client_invoices WHERE id = NEW.invoice_id FOR UPDATE;
  IF i.status <> 'posted' THEN RAISE EXCEPTION 'Money can be recorded only against a posted invoice'; END IF;
  IF i.project_id <> NEW.project_id THEN RAISE EXCEPTION 'This invoice belongs to another project'; END IF;
  SELECT coalesce(sum(amount), 0) INTO got FROM client_receipts WHERE invoice_id = NEW.invoice_id AND receipt_type = NEW.receipt_type AND id <> NEW.id;
  lim := CASE NEW.receipt_type WHEN 'retention' THEN i.retention_amount ELSE i.net_receivable END;
  IF got + NEW.amount > lim + 0.5 THEN RAISE EXCEPTION 'Only % is still due on this invoice', greatest(0, lim - got); END IF;
  IF auth.uid() IS NOT NULL THEN NEW.created_by := auth.uid(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_receipt_rules ON public.client_receipts;
CREATE TRIGGER trg_receipt_rules BEFORE INSERT OR UPDATE ON public.client_receipts FOR EACH ROW EXECUTE FUNCTION public.fn_receipt_rules();

-- ================================================================ reports: honest figures, and only for people who may see them
DROP VIEW IF EXISTS public.v_cost_vs_budget;
-- Budget and cost are both before GST, because GST paid on purchases is claimed back.
CREATE VIEW public.v_cost_vs_budget WITH (security_invoker = on) AS
WITH l AS (
  SELECT project_id, cost_code_id,
    sum(amount - gst_amount) FILTER (WHERE coalesce(reverses, entry_type) = 'committed') committed,
    sum(amount - gst_amount) FILTER (WHERE coalesce(reverses, entry_type) = 'actual') actual,
    sum(amount - gst_amount) FILTER (WHERE coalesce(reverses, entry_type) = 'actual' AND source_table IN ('vendor_bills','purchase_orders')) on_orders
  FROM public.cost_ledger GROUP BY 1, 2),
j AS (SELECT coalesce(b.project_id, l.project_id) project_id, coalesce(b.cost_code_id, l.cost_code_id) cost_code_id, coalesce(b.budget_amount, 0) budget, coalesce(l.committed, 0) committed, coalesce(l.actual, 0) actual, greatest(coalesce(l.committed, 0) - coalesce(l.on_orders, 0), 0) still_open, b.id IS NULL unbudgeted
  FROM public.budget_lines b FULL JOIN l ON l.project_id = b.project_id AND l.cost_code_id = b.cost_code_id)
SELECT j.project_id, j.cost_code_id, c.code cost_code, c.name cost_code_name, j.budget::numeric(14,2) budget_amount, j.committed committed_amount, j.actual actual_amount,
  (j.budget - j.actual - j.still_open)::numeric(14,2) variance_amount, j.still_open open_commitment, (j.actual + j.still_open)::numeric(14,2) forecast_amount, j.unbudgeted
FROM j JOIN public.cost_codes c ON c.id = j.cost_code_id WHERE j.budget <> 0 OR j.committed <> 0 OR j.actual <> 0;

DROP VIEW IF EXISTS public.v_receivables_aging;
CREATE VIEW public.v_receivables_aging WITH (security_invoker = on) AS
SELECT i.id invoice_id, i.project_id, i.invoice_number, i.net_receivable, coalesce(r.got, 0) received_amount, i.net_receivable - coalesce(r.got, 0) balance_due, i.due_date,
  CASE WHEN i.net_receivable - coalesce(r.got, 0) > 0.5 THEN greatest(0, CURRENT_DATE - i.due_date) ELSE 0 END days_overdue, i.client_id, i.retention_amount - coalesce(r.ret, 0) retention_due
FROM public.client_invoices i LEFT JOIN (SELECT invoice_id, sum(amount) FILTER (WHERE receipt_type = 'payment') got, sum(amount) FILTER (WHERE receipt_type = 'retention') ret FROM public.client_receipts GROUP BY 1) r ON r.invoice_id = i.id
WHERE i.status = 'posted';

DROP VIEW IF EXISTS public.v_project_margin;
-- Revenue is work billed and cost is work bought, both without GST. Retention is earned, only paid later.
CREATE VIEW public.v_project_margin WITH (security_invoker = on) AS
SELECT p.id project_id, p.name project_name, coalesce(i.gross, 0) total_billed, coalesce(l.cost, 0) total_actual_cost, coalesce(i.net, 0) total_receivable, coalesce(i.gst, 0) gst_billed, coalesce(i.ret, 0) - coalesce(r.ret, 0) retention_held, coalesce(r.got, 0) total_received
FROM public.projects p
LEFT JOIN (SELECT project_id, sum(gross_amount) gross, sum(net_receivable) net, sum(gst_amount) gst, sum(retention_amount) ret FROM public.client_invoices WHERE status = 'posted' GROUP BY 1) i ON i.project_id = p.id
LEFT JOIN (SELECT project_id, sum(amount) FILTER (WHERE receipt_type = 'payment') got, sum(amount) FILTER (WHERE receipt_type = 'retention') ret FROM public.client_receipts GROUP BY 1) r ON r.project_id = p.id
LEFT JOIN (SELECT project_id, sum(amount - gst_amount) cost FROM public.cost_ledger WHERE coalesce(reverses, entry_type) = 'actual' GROUP BY 1) l ON l.project_id = p.id;
REVOKE ALL ON public.v_cost_vs_budget, public.v_receivables_aging, public.v_project_margin FROM anon, authenticated;
GRANT SELECT ON public.v_cost_vs_budget, public.v_receivables_aging, public.v_project_margin TO authenticated;

-- ================================================================ small services for the app
/* Next free number across all projects, even ones the person cannot open. */
CREATE OR REPLACE FUNCTION public.next_doc_number(p_table text, p_prefix text) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c text := CASE p_table WHEN 'client_invoices' THEN 'invoice_number' WHEN 'purchase_orders' THEN 'po_number' WHEN 'po_headers' THEN 'po_number' WHEN 'purchase_requisitions' THEN 'pr_number' WHEN 'goods_receipts' THEN 'grn_number' WHEN 'subcontracts' THEN 'contract_number' WHEN 'measurement_sheets' THEN 'sheet_number' WHEN 'payment_certificates' THEN 'cert_number' WHEN 'variations' THEN 'variation_number' WHEN 'ncr_reports' THEN 'ncr_number' WHEN 'projects' THEN 'project_code' END; h text := upper(p_prefix) || '-' || to_char(CURRENT_DATE, 'YYYY') || '-'; m integer;
BEGIN
  IF c IS NULL OR public.fn_my_role() IS NULL THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  EXECUTE format('SELECT max(substring(%I from length($1) + 1)::integer) FROM public.%I WHERE starts_with(%I, $1) AND substring(%I from length($1) + 1) ~ ''^\d{1,8}$''', c, p_table, c, c) INTO m USING h;
  RETURN h || lpad((coalesce(m, 0) + 1)::text, 3, '0');
END $$;
/* Makes the budget match one BOQ version exactly: adds, updates and removes lines in one go. */
CREATE OR REPLACE FUNCTION public.derive_budget(p_project uuid, p_version uuid) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE k integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM boq_items WHERE boq_version_id = p_version AND project_id = p_project) THEN RAISE EXCEPTION 'This BOQ version has no items'; END IF;
  INSERT INTO budget_lines (project_id, boq_version_id, cost_code_id, budget_amount) SELECT p_project, p_version, cost_code_id, sum(total_amount - coalesce(gst_amount, 0)) FROM boq_items WHERE boq_version_id = p_version AND project_id = p_project GROUP BY cost_code_id
  ON CONFLICT (project_id, cost_code_id) DO UPDATE SET budget_amount = EXCLUDED.budget_amount, boq_version_id = EXCLUDED.boq_version_id, updated_at = now();
  GET DIAGNOSTICS k = ROW_COUNT;
  DELETE FROM budget_lines WHERE project_id = p_project AND cost_code_id NOT IN (SELECT cost_code_id FROM boq_items WHERE boq_version_id = p_version);
  RETURN k;
END $$;
REVOKE ALL ON FUNCTION public.next_doc_number(text,text), public.derive_budget(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_doc_number(text,text), public.derive_budget(uuid,uuid) TO authenticated;
-- Budgets made earlier from a BOQ still hold its GST. Only lines that match the BOQ total exactly are changed, so running this again does nothing.
UPDATE public.budget_lines b SET budget_amount = x.net FROM (SELECT boq_version_id, cost_code_id, sum(total_amount) gross, sum(total_amount - coalesce(gst_amount, 0)) net FROM public.boq_items GROUP BY 1, 2) x
WHERE x.boq_version_id = b.boq_version_id AND x.cost_code_id = b.cost_code_id AND abs(b.budget_amount - x.gross) < 0.05 AND x.gross <> x.net;

-- ================================================================ bring existing records into the cost ledger once
DO $$ DECLARE p record; c uuid[]; w numeric[]; BEGIN
  FOR p IN SELECT * FROM public.purchase_orders o WHERE project_id IS NOT NULL AND status IN ('Approved','Ordered','Partially Received','Received','Paid') AND NOT EXISTS (SELECT 1 FROM public.cost_ledger WHERE source_table = 'purchase_orders' AND source_id = o.id) LOOP
    PERFORM public.fn_post_cost(p.project_id, 'committed', p.total_amount, p.tax_amount, ARRAY[p.cost_code_id], ARRAY[1::numeric], 'purchase_orders', p.id);
    IF p.status IN ('Received','Paid') THEN PERFORM public.fn_post_cost(p.project_id, 'actual', p.total_amount, p.tax_amount, ARRAY[p.cost_code_id], ARRAY[1::numeric], 'purchase_orders', p.id); END IF;
  END LOOP;
  FOR p IN SELECT * FROM public.expenses e WHERE project_id IS NOT NULL AND status IN ('Approved','Paid') AND NOT EXISTS (SELECT 1 FROM public.cost_ledger WHERE source_table = 'expenses' AND source_id = e.id) LOOP
    PERFORM public.fn_post_cost(p.project_id, 'actual', p.amount, 0, ARRAY[p.cost_code_id], ARRAY[1::numeric], 'expenses', p.id);
  END LOOP;
END $$;

-- ================================================================ details a GST tax invoice must show
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS gstin text;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS gstin text, ADD COLUMN IF NOT EXISTS address text;

-- ================================================================ dashboard totals, worked out in the database so long histories stay fast
CREATE OR REPLACE VIEW public.v_monthly_money WITH (security_invoker = on) AS
SELECT project_id, date_trunc('month', d)::date AS month, sum(billed)::numeric(16,2) billed, sum(received)::numeric(16,2) received, sum(cost)::numeric(16,2) cost FROM (
  SELECT project_id, created_at AS d, gross_amount billed, 0 received, 0 cost FROM public.client_invoices WHERE status = 'posted'
  UNION ALL SELECT project_id, receipt_date::timestamptz, 0, amount, 0 FROM public.client_receipts
  UNION ALL SELECT project_id, created_at, 0, 0, amount - gst_amount FROM public.cost_ledger WHERE coalesce(reverses, entry_type) = 'actual') x GROUP BY 1, 2;
CREATE OR REPLACE VIEW public.v_daily_attendance WITH (security_invoker = on) AS
SELECT date, status, count(*)::integer AS people FROM public.attendance GROUP BY 1, 2;
REVOKE ALL ON public.v_monthly_money, public.v_daily_attendance FROM anon, authenticated;
GRANT SELECT ON public.v_monthly_money, public.v_daily_attendance TO authenticated;
