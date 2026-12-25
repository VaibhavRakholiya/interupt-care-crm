const assert = require('node:assert/strict');
const test = require('node:test');
require('./fake-rtdb.js');

globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null };
globalThis.firebaseRESTIntegration = { databaseURL: 'https://db.test', withAuth: async (u) => `${u}?auth=t`, getIdToken: async () => 't' };
require('../js/crm-data.js');
const C = globalThis.CrmData;

let rtdb;
const signIn = (uid) => { globalThis.firebaseAuth = { currentUser: { uid, email: `${uid}@x.in`, displayName: uid } }; };
test.beforeEach(async () => {
    rtdb = createFakeRtdb();
    globalThis.fetch = rtdb.fetch;
    signIn('owner');
    await C.load();
});

const line = (over) => ({ product_id: '', description: 'UPS', hsn: '8504', qty: 1, rate: 100, discount_pct: 0, gst_rate: 18, ...over });
const customer = () => C.save('customers', null, { name: 'Asha', gstin: '', address: '', city: '', state: 'Goa' });
const product = (over) => C.save('products', null, { name: 'UPS', category: 'ups', stock: 10, min_stock: 2, price: 100, ...over });

test('data is stored under interrupt-care-crm only', async () => {
    await customer();
    assert.equal(Object.keys(rtdb.get('/interrupt-care-crm/customers')).length, 1);
    assert.equal(rtdb.get('/timetracker'), null);
});

test('GST totals', () => {
    const items = [line({ qty: 3, rate: 333.33, discount_pct: 10 })];
    const intra = C.computeTotals(items, 'intra');
    assert.deepEqual([intra.taxable, intra.cgst, intra.sgst, intra.igst, intra.total], [899.99, 81, 81, 0, 1062]);
    assert.equal(C.computeTotals(items, 'inter').igst, 162);
    assert.equal(+(intra.taxable + intra.cgst + intra.sgst + intra.round_off).toFixed(2), intra.total);
});

test('amount in words, financial year', () => {
    assert.equal(C.amountInWords(0), 'Rupees Zero Only');
    assert.equal(C.amountInWords(12345678), 'Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only');
    assert.equal(C.financialYear('2027-03-31'), '26-27');
    assert.equal(C.financialYear('2027-04-01'), '27-28');
});

test('contract state and battery age', () => {
    const at = (end, bat) => C.describeContract({ end_date: end, battery_install_date: bat }, { battery_replace_months: 36 }, '2026-12-23');
    assert.equal(at('2026-12-22').state, 'expired');
    assert.equal(at('2027-01-22').state, 'expiring');
    assert.equal(at('2027-01-23').state, 'active');
    assert.equal(at('2027-01-23', '2023-12-24').battery_due, false);
    assert.equal(at('2027-01-23', '2023-12-23').battery_due, true);
});

test('first user is admin, the next waits, last admin stays', async () => {
    assert.equal(C.me().role, 'admin');
    await assert.rejects(C.setRole('owner', 'sales'), /admin/);
    signIn('tech');
    await C.load();
    assert.equal(C.me().role, 'pending');
    assert.equal(C.can('tickets:read'), false);
});

test('quotation to invoice moves stock once, payment settles, delete restores', async () => {
    const c = await customer(), p = await product(), svc = await product({ category: 'service', stock: 0 });
    const items = [line({ product_id: p.id, qty: 2 }), line({ product_id: p.id, qty: 1 }), line({ product_id: svc.id })];
    const q = await C.saveDocument(null, { doc_type: 'quotation', customer_id: c.id, date: '2026-12-23', due_date: '', tax_mode: 'inter', items, notes: '' });
    assert.equal(C.find('products', p.id).stock, 10);

    const inv = await C.convertQuotation(q.id);
    assert.match(inv.number, /^INV\/\d\d-\d\d\/0001$/);
    assert.equal(C.find('products', p.id).stock, 7);
    assert.equal(C.find('products', svc.id).stock, 0);
    await assert.rejects(C.convertQuotation(q.id), /already/);
    await assert.rejects(C.saveDocument(q.id, { ...q, notes: 'changed' }), /already invoiced/);
    await assert.rejects(C.removeCustomer(c.id), /cannot be deleted/);

    assert.equal((await C.recordPayment(inv.id, 72)).status, 'partial');
    await assert.rejects(C.recordPayment(inv.id, 9999), /Only ₹[\d,.]+ is due/);
    assert.equal(C.find('documents', inv.id).amount_paid, 72);
    const paid = await C.recordPayment(inv.id, inv.total - 72);
    assert.deepEqual([paid.status, paid.amount_paid], ['paid', paid.total]);

    await C.removeDocument(inv.id);
    assert.equal(C.find('products', p.id).stock, 10);
    assert.equal(C.find('documents', q.id).converted_invoice_id, undefined);
});

test('an invoice cannot sell more than is in stock', async () => {
    const c = await customer(), p = await product({ stock: 2 });
    const make = (...qtys) => C.saveDocument(null, { doc_type: 'invoice', customer_id: c.id, date: '2026-12-23', due_date: '', tax_mode: 'intra', items: qtys.map((qty) => line({ product_id: p.id, qty })), notes: '' });
    await assert.rejects(make(2, 1), /Not enough stock of UPS: 3 needed, 2 available/);
    assert.equal(C.db().documents.length, 0);
    await make(1, 1);
    assert.equal(C.find('products', p.id).stock, 0);
});

test('each role loads only the data it may read', async () => {
    const c = await customer();
    await product();
    const ticket = (assigned_to) => C.saveTicket(null, { customer_id: c.id, issue: 'x', type: 'repair', priority: 'high', assigned_to });
    await ticket('bob');
    await ticket('');
    signIn('bob');
    await C.load();
    assert.deepEqual([C.me().role, C.db().customers.length, C.db().users.length], ['pending', 0, 1]);

    const as = async (role) => {
        signIn('owner');
        await C.load();
        await C.setRole('bob', role);
        signIn('bob');
        await C.load();
        return ['customers', 'products', 'tickets', 'users'].map((n) => C.db()[n].length);
    };
    assert.deepEqual(await as('technician'), [1, 0, 1, 1]);
    assert.deepEqual(await as('sales'), [1, 1, 2, 1]);
});

test('a technician works a ticket up to resolved, sales closes it', async () => {
    const c = await customer();
    const t = await C.saveTicket(null, { customer_id: c.id, issue: 'x', type: 'repair', priority: 'high', assigned_to: 'tech' });
    for (const [uid, role] of [['tech', 'technician'], ['sam', 'sales']]) {
        signIn(uid);
        await C.load();
        signIn('owner');
        await C.load();
        await C.setRole(uid, role);
    }
    const work = (status) => C.updateWork(t.id, { status, diagnosis: '', parts_replaced: '' });
    signIn('tech');
    await C.load();
    await assert.rejects(work('closed'), /Only an admin or sales/);
    assert.equal((await work('resolved')).status, 'resolved');
    signIn('sam');
    await C.load();
    assert.equal((await work('closed')).status, 'closed');
    signIn('tech');
    await C.load();
    await assert.rejects(work('open'), /Only an admin or sales/);
});

test('only an admin has access to Team & Roles', async () => {
    assert.equal(C.can('users:manage'), true);
    signIn('sam');
    await C.load();
    for (const role of ['sales', 'technician']) {
        signIn('owner');
        await C.load();
        await C.setRole('sam', role);
        signIn('sam');
        await C.load();
        assert.equal(C.can('users:manage'), false);
        assert.deepEqual(C.db().users.map((u) => u.id), ['sam']);
    }
});

test('sales can still work while older rules refuse tickets', async () => {
    await customer();
    signIn('sam');
    await C.load();
    signIn('owner');
    await C.load();
    await C.setRole('sam', 'sales');
    signIn('sam');
    globalThis.fetch = (url, opt) => (url.includes('/tickets.json') ? Promise.resolve(new Response('{}', { status: 401 })) : rtdb.fetch(url, opt));
    await C.load();
    assert.deepEqual([C.db().customers.length, C.db().tickets.length], [1, 0]);
});

test('parallel invoices get different numbers', async () => {
    const c = await customer();
    const make = () => C.saveDocument(null, { doc_type: 'invoice', customer_id: c.id, date: '2026-12-23', due_date: '', tax_mode: 'intra', items: [line()], notes: '' });
    await Promise.all([make(), make(), make()]);
    await C.load();
    assert.equal(new Set(C.db().documents.map((d) => d.number)).size, 3);
});

test('lead converts to one customer', async () => {
    const l = await C.save('leads', null, { name: 'Ravi', phone: '9', company: 'Acme', value: 5, status: 'new' });
    const a = await C.convertLead(l.id), b = await C.convertLead(l.id);
    assert.equal(a.id, b.id);
    assert.equal(C.db().customers.length, 1);
    assert.deepEqual([a.name, a.contacts.length, a.contacts[0].name, a.contacts[0].phone], ['Acme', 1, 'Ravi', '9']);
});

test('the number to call comes from the contact persons, then the old customer phone', () => {
    assert.equal(C.customerPhone({ phone: '1', contacts: [{ phone: '' }, { phone: '2' }] }), '2');
    assert.equal(C.customerPhone({ phone: '1', contacts: [] }), '1');
    assert.equal(C.customerPhone({ contacts: [] }), '');
    assert.equal(C.customerPhone(null), '');
});

test('a customer keeps many contact persons, products and components', async () => {
    const c = await customer();
    const contacts = () => C.find('customers', c.id).contacts;
    assert.deepEqual(contacts(), []);
    await C.saveCustomerEntry(c.id, 'contacts', null, { name: 'Ravi', phone: '1' });
    await C.saveCustomerEntry(c.id, 'contacts', null, { name: 'Meera', phone: '2' });
    const [ravi] = contacts();
    await C.saveCustomerEntry(c.id, 'contacts', ravi.id, { phone: '3' });
    await C.save('customers', c.id, { name: 'Asha K' });
    assert.deepEqual(contacts().map((p) => [p.name, p.phone]).sort(), [['Meera', '2'], ['Ravi', '3']]);
    await C.saveCustomerEntry(c.id, 'products', null, { make: 'APC' });
    assert.deepEqual([contacts().length, C.find('customers', c.id).products[0].make], [2, 'APC']);
    await C.saveCustomerEntry(c.id, 'components', null, { name: 'Fan', quantity: 2 });
    assert.deepEqual([contacts().length, C.find('customers', c.id).components[0].name], [2, 'Fan']);
    await C.removeCustomerEntry(c.id, 'contacts', ravi.id);
    assert.deepEqual(contacts().map((p) => p.name), ['Meera']);
    await assert.rejects(C.saveCustomerEntry(c.id, 'contacts', ravi.id, { phone: '4' }), /no longer exists/);
});

test('ticket work is logged', async () => {
    const c = await customer();
    const t = await C.saveTicket(null, { customer_id: c.id, issue: 'Beeping', type: 'repair', priority: 'high', assigned_to: '' });
    assert.equal(t.number, 'TKT-0001');
    const done = await C.updateWork(t.id, { status: 'resolved', diagnosis: 'Bad cell', parts_replaced: '', note: 'Tested' });
    assert.equal(done.log.length, 2);
    assert.match(done.log.map((l) => l.text).join('|'), /Status: Resolved · Diagnosis: Bad cell · Tested/);
    assert.equal(C.dashboard().open_tickets, 0);
});

test('a slow earlier read does not hide a newer save', async () => {
    let release;
    globalThis.fetch = async (...args) => {
        const res = await rtdb.fetch(...args);
        await new Promise((r) => { release = r; });
        return res;
    };
    const slow = C.load();
    await new Promise((r) => setTimeout(r, 5));
    globalThis.fetch = rtdb.fetch;
    const c = await customer();
    release();
    await slow;
    assert.equal(C.find('customers', c.id)?.name, 'Asha');
});
