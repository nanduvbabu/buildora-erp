// Sample company used by the test lab. All names and figures are invented.
const iso = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

export const COST_CODES = [
  ['01.01.001', 'Excavation & earthwork', 'subcontract'], ['01.02.001', 'M25 concrete', 'material'], ['01.02.002', 'TMT steel', 'material'],
  ['01.03.001', 'Blockwork', 'labor'], ['01.04.001', 'Finishes', 'subcontract'], ['02.01.001', 'Plant & machinery', 'equipment'],
];

export async function seed(lab) {
  const { one, db } = lab; const people = [];
  // The migrations insert demo rows; clear them so every figure in the lab is known.
  await db.exec('TRUNCATE projects, employees, clients, contractors, vendors, materials, equipment, app_users, cost_codes CASCADE');
  for (const [role, name] of [['SUPER_ADMIN', 'Asha Menon'], ['Admin', 'Rahul Nair'], ['PROJECT_MANAGER', 'Divya Thomas'], ['ENGINEER', 'Arun Das'], ['VIEWER', 'Meera Iyer'], ['HR_MANAGER', 'Salim Khan']]) people.push(await lab.addUser(role, name));
  const [admin, second, pm, eng] = people; const u = admin.authId;
  await db.query(`UPDATE employees SET manager_id=$1 WHERE id<>$1`, [pm.employeeId]);
  const ins = async (t, o) => { const k = Object.keys(o); return (await one(`INSERT INTO ${t} (${k.join(',')}) VALUES (${k.map((_, i) => `$${i + 1}`)}) RETURNING *`, Object.values(o))); };
  const client = await ins('clients', { name: 'Skyline Developers', contact_person: 'R. Varma', status: 'Active' });
  const p1 = await ins('projects', { project_code: 'PRJ-101', name: 'Skyline Tower', client: client.name, status: 'Active', completion_pct: 46, start_date: iso(-200), end_date: iso(160), budget: 14000000, location: 'Kochi', manager_id: pm.employeeId, contract_value: 18500000, retention_pct: 5 });
  const p2 = await ins('projects', { project_code: 'PRJ-102', name: 'Marina Villas', client: client.name, status: 'Active', completion_pct: 18, start_date: iso(-60), end_date: iso(300), budget: 9000000, location: 'Thrissur', manager_id: pm.employeeId, contract_value: 11200000, retention_pct: 5 });
  for (const p of people.slice(0, 4)) await db.query(`INSERT INTO project_members (project_id,user_id,role) VALUES ($1,$2,'member') ON CONFLICT (project_id,user_id) DO NOTHING`, [p1.id, p.authId]);
  const cc = {}; for (const [code, name, cost_type] of COST_CODES) { const [g, w, i] = code.split('.'); cc[code] = (await ins('cost_codes', { code, group_code: g, work_type_code: w, item_code: i, name, cost_type })).id; }
  const v = await ins('boq_versions', { project_id: p1.id, version_no: 1, title: 'Tender BOQ', created_by: u });
  const lines = [['EX-01', 'Excavation in soil', 'cum', 640, 290, '01.01.001'], ['RC-01', 'M25 concrete', 'cum', 420, 6800, '01.02.001'], ['ST-01', 'TMT steel Fe500D', 'MT', 62, 71000, '01.02.002'], ['BW-01', 'Solid blockwork', 'sqm', 2900, 780, '01.03.001'], ['FN-01', 'Plaster and paint', 'sqm', 5200, 410, '01.04.001']];
  const items = [];
  for (const [item_code, description, unit, quantity, unit_rate, c] of lines) {
    const base = quantity * unit_rate, gst = Math.round(base * 0.18 * 100) / 100;
    items.push(await ins('boq_items', { project_id: p1.id, boq_version_id: v.id, cost_code_id: cc[c], item_code, description, unit, quantity, unit_rate, gst_rate: 18, gst_amount: gst, total_amount: base + gst }));
    await ins('budget_lines', { project_id: p1.id, boq_version_id: v.id, cost_code_id: cc[c], budget_amount: base });
  }
  const vendor = await ins('vendors', { name: 'Sample Steels', category: 'Steel', status: 'Active' }); await ins('vendors', { name: 'Coastal Cement', category: 'Cement', status: 'Active' });
  await ins('contractors', { name: 'Kerala Blockworks', specialization: 'Masonry', status: 'Active' });
  await ins('materials', { item_name: 'Cement OPC 53', category: 'Cement', current_stock: 60, unit: 'bags', reorder_level: 100, status: 'Low Stock', location: 'Main store' });
  await ins('materials', { item_name: 'TMT steel 12 mm', category: 'Steel', current_stock: 6.2, unit: 'MT', reorder_level: 3, status: 'Healthy', location: 'Yard' });
  await ins('equipment', { name: 'Excavator 02', category: 'Earthmoving', serial_number: 'EX-7781', current_project_id: p1.id, status: 'In Use', next_maintenance_date: iso(5) });
  await ins('equipment', { name: 'Concrete pump', category: 'Concrete', serial_number: 'CP-1120', status: 'Available', next_maintenance_date: iso(-3) });
  await ins('purchase_orders', { po_number: 'PO-2026-011', vendor_id: vendor.id, project_id: p1.id, order_date: iso(-20), expected_delivery: iso(-6), total_amount: 1840000, status: 'Ordered', line_items: JSON.stringify([{ description: 'TMT steel 12 mm', quantity: 25, unit_price: 73600 }]) });
  for (const [title, status, priority, due] of [['Waterproof lift shaft', 'In Progress', 'High', -2], ['Check slab level', 'Review', 'Medium', 1], ['Fix site lights', 'Completed', 'Critical', -4], ['Order door frames', 'Blocked', 'High', 2], ['Tile sample approval', 'To Do', 'Low', 12]]) await ins('tasks', { project_id: p1.id, title, status, priority, assigned_to: eng.employeeId, due_date: iso(due) });
  for (const [title, d, status, act] of [['Foundation', -130, 'achieved', -128], ['Structure', -30, 'achieved', -24], ['Plaster', -3, 'delayed', null], ['Finishes', 80, 'pending', null], ['Handover', 158, 'pending', null]]) await ins('project_milestones', { project_id: p1.id, title, target_date: iso(d), actual_date: act === null ? null : iso(act), status });
  await ins('ncr_reports', { project_id: p1.id, ncr_number: 'NCR-07', description: 'Honeycomb in column C4, level 3', severity: 'high', status: 'open' });
  await ins('safety_incidents', { project_id: p1.id, incident_date: iso(-1), reported_by: eng.employeeId, severity: 'Major', description: 'Loose plank on scaffold, level 4', action_taken: 'Work stopped. Plank fixed.', status: 'Open' });
  await ins('expenses', { project_id: p1.id, title: 'Diesel for generator', amount: 5000, category: 'Overhead', date: iso(-2), status: 'Pending', submitted_by: eng.employeeId });
  await ins('site_reports', { project_id: p1.id, report_date: iso(-1), submitted_by: eng.employeeId, weather: 'Sunny', work_completed: 'Level 4 slab shuttering' });
  await ins('leave_requests', { employee_id: eng.employeeId, leave_type: 'Annual Leave', start_date: iso(4), end_date: iso(6), status: 'Pending', reason: 'Family function', current_approval_step: 1 });
  await ins('leave_balances', { employee_id: eng.employeeId, year: +iso(4).slice(0, 4), annual_total: 14, sick_total: 7, casual_total: 7 });
  await ins('subcontracts', { project_id: p1.id, contract_number: 'SC-2026-001', title: 'Blockwork, levels 1 to 5', contract_value: 2262000, retention_pct: 5, created_by: u });
  const st = async (t, id, by) => { await db.query(`UPDATE ${t} SET status='submitted' WHERE id=$1`, [id]); await db.query(`UPDATE ${t} SET status='approved', approved_by=$2 WHERE id=$1`, [id, by]); await db.query(`UPDATE ${t} SET status='posted' WHERE id=$1`, [id]); };
  for (const [no, gross, due, paid] of [['RA-2026-001', 3200000, -70, 3587200], ['RA-2026-002', 2600000, -18, 900000], ['RA-2026-003', 1250000, 14, 0]]) {
    const ret = gross * 0.05, gst = (gross - ret) * 0.18; const i = await ins('client_invoices', { project_id: p1.id, client_id: client.id, invoice_number: no, gross_amount: gross, retention_pct: 5, retention_amount: ret, gst_rate: 18, gst_amount: gst, net_receivable: gross - ret + gst, due_date: iso(due), created_by: u });
    await st('client_invoices', i.id, second.authId); if (paid) await ins('client_receipts', { project_id: p1.id, invoice_id: i.id, amount: paid });
  }
  const po = await ins('po_headers', { project_id: p1.id, vendor_id: vendor.id, po_number: 'CPO-2026-001', subtotal: 3550000, gst_amount: 639000, total_amount: 4189000, created_by: u });
  const poi = await ins('po_items', { project_id: p1.id, po_id: po.id, cost_code_id: cc['01.02.002'], description: 'TMT steel Fe500D', unit: 'MT', quantity: 50, unit_rate: 71000, gst_rate: 18, gst_amount: 639000, line_total: 4189000 });
  await st('po_headers', po.id, second.authId);
  await ins('stores', { project_id: p1.id, name: 'Main store', location: 'Gate 2' });
  const g = await ins('goods_receipts', { project_id: p1.id, po_id: po.id, grn_number: 'GRN-2026-001', created_by: u }); await ins('grn_items', { project_id: p1.id, grn_id: g.id, po_item_id: poi.id, cost_code_id: cc['01.02.002'], quantity_received: 30 }); await st('goods_receipts', g.id, second.authId);
  const b = await ins('vendor_bills', { project_id: p1.id, po_id: po.id, grn_id: g.id, bill_number: 'SS/881', subtotal: 2130000, gst_amount: 383400, total_amount: 2513400, created_by: u }); await st('vendor_bills', b.id, second.authId);
  for (const [k, val] of Object.entries({ company_name: 'Sample Builders Pvt Ltd', registration_number: 'SAMPLE-0001', address: 'Kochi, Kerala' })) await db.query('INSERT INTO company_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, val]);
  Object.assign(people, { p1, p2, cc, items, po, client, vendor }); return people;
}
