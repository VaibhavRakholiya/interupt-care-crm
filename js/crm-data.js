/**
 * CRM data layer (TASK-960): records, business rules and Firebase access.
 *
 * Everything lives under interrupt-care-crm, one node per record, and is written
 * with multi-path PATCHes. Two people editing different records never overwrite
 * each other, and an invoice and its stock movement land together or not at all.
 */

const CrmData = (() => {
    const LABELS = {
        new: 'New', contacted: 'Contacted', quoted: 'Quoted', won: 'Won', lost: 'Lost',
        ups: 'UPS', battery: 'Battery', inverter: 'Inverter', accessory: 'Accessory', service: 'Service',
        repair: 'Repair', installation: 'Installation', amc_visit: 'AMC visit',
        battery_replacement: 'Battery replacement', complaint: 'Complaint',
        emergency: 'Emergency', high: 'High', standard: 'Standard',
        open: 'Open', in_progress: 'In progress', on_hold: 'On hold', resolved: 'Resolved', closed: 'Closed',
        draft: 'Draft', sent: 'Sent', accepted: 'Accepted', rejected: 'Rejected',
        unpaid: 'Unpaid', partial: 'Partially paid', paid: 'Paid',
        warranty: 'Warranty', amc: 'AMC', active: 'Active', expiring: 'Expiring', expired: 'Expired',
        admin: 'Admin', sales: 'Sales', technician: 'Technician', pending: 'Pending approval',
        quotation: 'Quotation', invoice: 'Invoice',
    };

    const STAGES = ['new', 'contacted', 'quoted', 'won', 'lost'];
    const ROLES  = ['admin', 'sales', 'technician', 'pending'];
    const PERMISSIONS = {
        admin:      ['*'],
        sales:      ['leads:read', 'customers:read', 'customers:write', 'products:read', 'products:write', 'docs:read', 'docs:write',
                     'tickets:read', 'tickets:close'],
        technician: ['tickets:read'],
        pending:    [],
    };
    // What each role may read; database.rules.json enforces the same list.
    const READS = {
        admin:      ['settings', 'leads', 'customers', 'products', 'documents', 'tickets', 'contracts', 'users'],
        sales:      ['settings', 'leads', 'customers', 'products', 'documents', 'tickets'],
        technician: ['settings', 'customers', 'tickets'],
    };
    const DEFAULT_SETTINGS = {
        company_name: '', tagline: '', gstin: '', state: 'Maharashtra', phone: '', email: '',
        address: '', bank_details: '', terms: '', battery_replace_months: 36,
    };
    const COLLECTIONS = ['leads', 'customers', 'products', 'documents', 'tickets', 'contracts', 'users'];

    // Lists kept inside a customer record, one node per entry.
    const CUSTOMER_LISTS = ['contacts', 'products', 'components'];

    // ── Formatting and rules (pure) ───────────────────────
    const label  = (v) => LABELS[v] ?? v;
    const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

    function inr(n, decimals = 0) {
        return '₹' + (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    }

    /** Local calendar date; toISOString() would give yesterday before 05:30 IST. */
    function isoDate(d = new Date()) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function computeTotals(items, mode) {
        let subtotal = 0, discount = 0, tax = 0;
        items.forEach((it) => {
            const gross = (Number(it.qty) || 0) * (Number(it.rate) || 0);
            const disc  = gross * (Number(it.discount_pct) || 0) / 100;
            subtotal += gross;
            discount += disc;
            tax      += (gross - disc) * (Number(it.gst_rate) || 0) / 100;
        });
        const taxable = round2(subtotal - discount);
        tax = round2(tax);
        const total = Math.round(taxable + tax);
        const half  = round2(tax / 2);
        return {
            subtotal: round2(subtotal), discount: round2(discount), taxable,
            cgst: mode === 'intra' ? half : 0,
            sgst: mode === 'intra' ? round2(tax - half) : 0,
            igst: mode === 'inter' ? tax : 0,
            round_off: round2(total - taxable - tax),
            total,
        };
    }

    const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
        'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    function words(n) {
        if (n < 20)  return ONES[n];
        if (n < 100) return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(' ');
        const [size, name] = [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']].find(([s]) => n >= s);
        return [words(Math.floor(n / size)), name, words(n % size)].filter(Boolean).join(' ');
    }

    function amountInWords(amount) {
        return `Rupees ${words(Math.round(amount)) || 'Zero'} Only`;
    }

    function financialYear(date) {
        const [y, m] = date.split('-').map(Number);
        const start = m >= 4 ? y : y - 1;
        return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
    }

    function paymentStatus(paid, total) {
        if (paid >= total) return 'paid';
        return paid > 0 ? 'partial' : 'unpaid';
    }

    function daysBetween(from, to) {
        return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
    }

    function monthsBetween(from, to) {
        const [fy, fm, fd] = from.split('-').map(Number);
        const [ty, tm, td] = to.split('-').map(Number);
        return Math.max(0, (ty - fy) * 12 + tm - fm - (td < fd ? 1 : 0));
    }

    /** Adds what is worked out from dates rather than stored. */
    function describeContract(c, settings, today = isoDate()) {
        const days_left = daysBetween(today, c.end_date);
        const battery_age_months = c.battery_install_date ? monthsBetween(c.battery_install_date, today) : null;
        return {
            ...c, days_left, battery_age_months,
            state: days_left < 0 ? 'expired' : days_left <= 30 ? 'expiring' : 'active',
            battery_due: battery_age_months !== null && battery_age_months >= settings.battery_replace_months,
        };
    }

    const isLowStock     = (p) => p.category !== 'service' && p.stock <= p.min_stock;
    const isActiveTicket = (t) => !['resolved', 'closed'].includes(t.status);

    function can(user, perm) {
        const perms = PERMISSIONS[user?.role] || [];
        return perms.includes('*') || perms.includes(perm);
    }

    // ── Firebase access ───────────────────────────────────
    let _db = null;
    let _me = null;
    let _loadsStarted = 0;
    let _loadShown = 0;

    const newId = (prefix) => `${prefix}_${crypto.randomUUID()}`;

    async function request(path, { method = 'GET', body, headers = {}, query = '' } = {}) {
        const api = window.firebaseRESTIntegration;
        const res = await fetch(await api.withAuth(`${api.databaseURL}/interrupt-care-crm${path}.json`) + query, {
            method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (res.status === 401) throw Object.assign(new Error('Your role does not allow this, or your session has ended.'), { denied: true });
        if (!res.ok && res.status !== 412) throw new Error(`Could not reach the CRM data (HTTP ${res.status}).`);
        return res;
    }

    /** Read-modify-write one node, retrying when somebody else wrote it first. */
    async function transact(path, change) {
        for (let attempt = 0; attempt < 6; attempt++) {
            const res  = await request(path, { headers: { 'X-Firebase-ETag': 'true' } });
            const next = change(await res.json());
            if (next === undefined) return;
            const put = await request(path, { method: 'PUT', body: next, headers: { 'if-match': res.headers.get('etag') } });
            if (put.ok) return next;
            await new Promise((r) => setTimeout(r, 80 * (attempt + 1) + Math.random() * 80));
        }
        throw new Error('Someone else is saving at the same time. Please try again.');
    }

    /** The signed-in person's team record, created on their first visit. */
    async function loadMe(user) {
        const path = `/users/${user.uid}`;
        const saved = await (await request(path)).json();
        if (saved) return saved;
        // The first person in sets up the business; everyone after needs approval.
        // Only an empty team list is readable here, so a refusal means others exist.
        const isFirst = await request('/users').then(async (res) => !(await res.json()), (e) => {
            if (e.denied) return false;
            throw e;
        });
        return transact(path, (mine) => mine || {
            id: user.uid, email: user.email || '',
            name: user.displayName || localStorage.getItem('username') || '',
            role: isFirst ? 'admin' : 'pending',
        });
    }

    // shortcut: every load reads whole collections, move to per-collection queries past a few thousand records
    async function load() {
        const turn = ++_loadsStarted;
        await window.firebaseRESTIntegration.getIdToken();   // waits for a saved login to be restored
        const user = window.firebaseAuth.currentUser;
        if (!user) throw new Error('Your session has ended. Please sign in again.');

        const me = await loadMe(user);
        const raw = { users: { [user.uid]: me } };
        await Promise.all((READS[me.role] || []).map(async (name) => {
            const ownOnly = name === 'tickets' && me.role === 'technician';
            const query = ownOnly ? `&orderBy="assigned_to"&equalTo=${encodeURIComponent(JSON.stringify(user.uid))}` : '';
            try {
                raw[name] = await (await request(`/${name}`, { query })).json();
            } catch (e) {
                // shortcut: rules published before TASK-971 refuse this read, remove once the new rules are live
                if (!(e.denied && name === 'tickets' && me.role === 'sales')) throw e;
                console.warn('CRM: service tickets need the latest database.rules.json to be published.');
            }
        }));

        // A slow read that began before a save must not replace the newer data.
        if (turn < _loadShown) return;
        _loadShown = turn;

        const db = { settings: { ...DEFAULT_SETTINGS, ...raw.settings } };
        COLLECTIONS.forEach((name) => {
            db[name] = Object.values(raw[name] || {}).filter((r) => r && r.id);
        });
        const newestFirst = (a, b) => String(b.created_at).localeCompare(String(a.created_at));
        ['leads', 'documents', 'tickets', 'contracts'].forEach((name) => db[name].sort(newestFirst));
        ['customers', 'products', 'users'].forEach((name) => db[name].sort((a, b) => a.name.localeCompare(b.name)));
        db.contracts = db.contracts.map((c) => describeContract(c, db.settings));
        db.tickets.forEach((t) => {
            t.log = Object.values(t.log || {}).sort((a, b) => b.at.localeCompare(a.at));
        });
        db.customers.forEach((c) => {
            CUSTOMER_LISTS.forEach((list) => {
                c[list] = Object.values(c[list] || {}).filter((r) => r.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
            });
        });
        _db = db;
        _me = db.users.find((u) => u.id === user.uid);
    }

    /** All paths are applied together. Reloads so callers always render saved data. */
    async function commit(updates) {
        await request('', { method: 'PATCH', body: updates });
        await load();
    }

    function find(name, id) {
        return _db[name].find((r) => r.id === id) || null;
    }

    function mustFind(name, id) {
        const record = find(name, id);
        if (!record) throw new Error('This record no longer exists.');
        return record;
    }

    async function nextNumber(prefix) {
        const n = await transact(`/counters/${prefix.replace(/\W/g, '_')}`, (v) => (v || 0) + 1);
        return `${prefix}${String(n).padStart(4, '0')}`;
    }

    function fieldUpdates(path, fields) {
        return Object.fromEntries(Object.entries(fields).map(([k, v]) => [`${path}/${k}`, v]));
    }

    /** Create or edit a record that needs no extra rules. Edits write only the given fields. */
    async function save(name, id, fields) {
        if (id) {
            await load();
            mustFind(name, id);
            await commit(fieldUpdates(`${name}/${id}`, fields));
        } else {
            id = newId(name[0]);
            await commit({ [`${name}/${id}`]: { ...fields, id, created_at: new Date().toISOString() } });
        }
        return find(name, id);
    }

    const remove = (name, id) => commit({ [`${name}/${id}`]: null });

    async function removeCustomer(id) {
        await load();
        if (['documents', 'tickets', 'contracts'].some((n) => _db[n].some((r) => r.customer_id === id))) {
            throw new Error('This customer has quotations, invoices, tickets or contracts, so it cannot be deleted.');
        }
        const updates = { [`customers/${id}`]: null };
        _db.leads.filter((l) => l.customer_id === id).forEach((l) => { updates[`leads/${l.id}/customer_id`] = null; });
        await commit(updates);
    }

    /** Number to call: the first contact person with one, else the phone saved on the customer before TASK-976. */
    const customerPhone = (customer) => customer?.contacts.find((p) => p.phone)?.phone || customer?.phone || '';

    /** Add or edit one entry of a customer's list. */
    async function saveCustomerEntry(customerId, list, id, fields) {
        await load();
        const customer = mustFind('customers', customerId);
        if (id && !customer[list].some((r) => r.id === id)) throw new Error('This record no longer exists.');
        const entryId = id || newId(list[0]);
        const path = `customers/${customerId}/${list}/${entryId}`;
        await commit(id ? fieldUpdates(path, fields) : { [path]: { ...fields, id: entryId, created_at: new Date().toISOString() } });
    }

    const removeCustomerEntry = (customerId, list, id) => commit({ [`customers/${customerId}/${list}/${id}`]: null });

    async function convertLead(id) {
        await load();
        const lead = mustFind('leads', id);
        const existing = lead.customer_id && find('customers', lead.customer_id);
        if (existing) return existing;
        const customerId = newId('c'), contactId = newId('c'), created_at = new Date().toISOString();
        await commit({
            [`customers/${customerId}`]: {
                id: customerId, created_at,
                name: lead.company || lead.name, gstin: '', address: '', city: '', state: _db.settings.state,
                contacts: { [contactId]: { id: contactId, created_at, name: lead.name, phone: lead.phone, email: lead.email || '' } },
            },
            [`leads/${id}/customer_id`]: customerId,
        });
        return find('customers', customerId);
    }

    const adjustStock = (id, delta) => commit({ [`products/${id}/stock`]: { '.sv': { increment: delta } } });

    /** Quantity per stocked product across an invoice's lines. */
    function stockNeeded(items) {
        const qty = {};
        items.forEach((it) => {
            const product = it.product_id && find('products', it.product_id);
            if (product && product.category !== 'service') qty[product.id] = (qty[product.id] || 0) + it.qty;
        });
        return qty;
    }

    /** Stock changes for an invoice's lines: sign -1 to sell, +1 to put back. */
    function stockMoves(items, sign) {
        return Object.fromEntries(Object.entries(stockNeeded(items)).map(([id, n]) => [`products/${id}/stock`, { '.sv': { increment: sign * n } }]));
    }

    function checkStock(items) {
        Object.entries(stockNeeded(items)).forEach(([id, qty]) => {
            const { name, stock } = find('products', id);
            if (qty > stock) throw new Error(`Not enough stock of ${name}: ${qty} needed, ${stock} available.`);
        });
    }

    async function createDocument(fields, extra = () => ({})) {
        const isInvoice = fields.doc_type === 'invoice';
        if (isInvoice) checkStock(fields.items);
        const c = mustFind('customers', fields.customer_id);
        const id = newId('d');
        const totals = computeTotals(fields.items, fields.tax_mode);
        const doc = {
            ...fields, ...totals, id, created_at: new Date().toISOString(),
            number: await nextNumber(`${isInvoice ? 'INV' : 'QT'}/${financialYear(fields.date)}/`),
            // Copied so a later change to the customer never alters an issued document.
            customer: { name: c.name, phone: customerPhone(c), company: c.company, gstin: c.gstin, address: c.address, city: c.city, state: c.state },
            amount_paid: 0,
            status: isInvoice ? paymentStatus(0, totals.total) : 'draft',
        };
        await commit({ [`documents/${id}`]: doc, ...(isInvoice ? stockMoves(fields.items, -1) : {}), ...extra(id) });
        return find('documents', id);
    }

    async function saveDocument(id, fields) {
        await load();
        if (!id) return createDocument(fields);
        const before = mustFind('documents', id);
        if (before.doc_type !== 'quotation') throw new Error('An issued invoice cannot be edited.');
        if (before.converted_invoice_id) throw new Error('This quotation is already invoiced, so it cannot be edited.');
        const { date, due_date, tax_mode, items, notes } = fields;
        await commit(fieldUpdates(`documents/${id}`, { date, due_date, tax_mode, items, notes, ...computeTotals(items, tax_mode) }));
        return find('documents', id);
    }

    async function convertQuotation(id) {
        await load();
        const q = mustFind('documents', id);
        if (q.converted_invoice_id) throw new Error('This quotation is already invoiced.');
        return createDocument({
            doc_type: 'invoice', customer_id: q.customer_id, date: isoDate(), due_date: '',
            tax_mode: q.tax_mode, items: q.items, notes: q.notes, quotation_id: q.id,
        }, (invoiceId) => ({
            [`documents/${id}/converted_invoice_id`]: invoiceId,
            [`documents/${id}/status`]: 'accepted',
        }));
    }

    async function recordPayment(id, amount) {
        if (!(amount > 0)) throw new Error('Enter an amount above zero.');
        await load();
        const d = mustFind('documents', id);
        const due = round2(d.total - d.amount_paid);
        if (round2(amount) > due) throw new Error(`Only ${inr(due, 2)} is due on ${d.number}. Enter that amount or less.`);
        const paid = round2(d.amount_paid + amount);
        await commit(fieldUpdates(`documents/${id}`, { amount_paid: paid, status: paymentStatus(paid, d.total) }));
        return find('documents', id);
    }

    async function removeDocument(id) {
        await load();
        const d = mustFind('documents', id);
        const updates = { [`documents/${id}`]: null };
        if (d.doc_type === 'invoice') {
            Object.assign(updates, stockMoves(d.items, 1));
            if (d.quotation_id && find('documents', d.quotation_id)) updates[`documents/${d.quotation_id}/converted_invoice_id`] = null;
        }
        await commit(updates);
    }

    function logEntry(id, text) {
        return { [`tickets/${id}/log/${newId('l')}`]: { text, by: _me.name || _me.email, at: new Date().toISOString() } };
    }

    async function saveTicket(id, fields) {
        await load();
        if (!id) {
            id = newId('t');
            const entry = { text: 'Ticket logged', by: _me.name || _me.email, at: new Date().toISOString() };
            await commit({
                [`tickets/${id}`]: {
                    status: 'open', diagnosis: '', parts_replaced: '', ...fields, id,
                    number: await nextNumber('TKT-'), created_at: entry.at, log: { [newId('l')]: entry },
                },
            });
            return find('tickets', id);
        }
        const before = mustFind('tickets', id);
        const changes = [];
        if (fields.status !== before.status) changes.push(`Status: ${label(fields.status)}`);
        if ((fields.assigned_to || '') !== (before.assigned_to || '')) {
            const tech = find('users', fields.assigned_to);
            changes.push(tech ? `Assigned to ${tech.name || tech.email}` : 'Unassigned');
        }
        await commit({
            ...fieldUpdates(`tickets/${id}`, fields),
            ...logEntry(id, changes.join(' · ') || 'Details updated'),
        });
        return find('tickets', id);
    }

    async function updateWork(id, { note, ...fields }) {
        await load();
        const before = mustFind('tickets', id);
        if (!can(_me, 'tickets:close') && [before.status, fields.status].includes('closed')) {
            throw new Error('Only an admin or sales user can close a ticket or change a closed one.');
        }
        const text = [
            fields.status !== before.status && `Status: ${label(fields.status)}`,
            fields.diagnosis !== before.diagnosis && `Diagnosis: ${fields.diagnosis || 'cleared'}`,
            fields.parts_replaced !== before.parts_replaced && `Parts: ${fields.parts_replaced || 'cleared'}`,
            note,
        ].filter(Boolean).join(' · ');
        if (text) await commit({ ...fieldUpdates(`tickets/${id}`, fields), ...logEntry(id, text) });
        return find('tickets', id);
    }

    async function setRole(id, role) {
        await transact('/users', (users) => {
            const next = { ...users, [id]: { ...users[id], role } };
            if (!Object.values(next).some((u) => u.role === 'admin')) throw new Error('At least one admin is needed.');
            return next;
        });
        await load();
        return find('users', id);
    }

    const saveSettings = (fields) => commit({ settings: fields });

    function dashboard(today = isoDate()) {
        const invoices = _db.documents.filter((d) => d.doc_type === 'invoice');
        const [y, m] = today.split('-').map(Number);
        const monthly = [5, 4, 3, 2, 1, 0].map((back) => {
            const start = new Date(y, m - 1 - back, 1);
            const month = isoDate(start).slice(0, 7);
            const inMonth = invoices.filter((d) => d.date.startsWith(month));
            return {
                name: start.toLocaleDateString('en-IN', { month: 'short' }),
                sales: inMonth.reduce((a, d) => a + d.total, 0), count: inMonth.length,
            };
        });
        const active = _db.tickets.filter(isActiveTicket);
        return {
            monthly,
            outstanding: invoices.reduce((a, d) => a + d.total - d.amount_paid, 0),
            open_tickets: active.length,
            emergency_tickets: active.filter((t) => t.priority === 'emergency').length,
            low_stock: _db.products.filter(isLowStock),
            expiring: _db.contracts.filter((c) => c.state === 'expiring').sort((a, b) => a.days_left - b.days_left),
            battery_due: _db.contracts.filter((c) => c.battery_due),
            pipeline: STAGES.map((status) => {
                const leads = _db.leads.filter((l) => l.status === status);
                return { status, count: leads.length, value: leads.reduce((a, l) => a + l.value, 0) };
            }),
            recent_tickets: _db.tickets.slice(0, 5),
        };
    }

    return {
        STAGES, ROLES,
        label, inr, isoDate, computeTotals, amountInWords, financialYear, paymentStatus, describeContract, isLowStock, isActiveTicket,
        can: (perm) => can(_me, perm),
        db: () => _db, me: () => _me, find, load,
        save, remove, removeCustomer, saveCustomerEntry, removeCustomerEntry, customerPhone, convertLead, adjustStock,
        saveDocument, convertQuotation, recordPayment, removeDocument,
        saveTicket, updateWork, setRole, saveSettings, dashboard,
    };
})();

window.CrmData = CrmData;
