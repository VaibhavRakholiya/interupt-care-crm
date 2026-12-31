/**
 * CRM screens (TASK-960): command center, leads, customers, products, quotations,
 * GST invoices, service tickets, warranty & AMC, team and company settings.
 *
 * All of them render into #view-crm. Routes:
 *   #crm  #leads  #customers[/:id]  #products  #quotations[/new]  #invoices[/new]
 *   #documents/:id/print|edit  #tickets[/new]  #contracts  #team  #company
 */

const Crm = (() => {
    const D = CrmData;
    const { label, inr, can } = D;
    const esc = (s) => UI.escHtml(s);

    const NAV = [
        { route: 'crm',        label: 'Command Center',   icon: 'fa-bolt',                perm: 'dashboard:read' },
        { route: 'leads',      label: 'Leads Pipeline',   icon: 'fa-bullseye',            perm: 'leads:read' },
        { route: 'customers',  label: 'Customers',        icon: 'fa-users',               perm: 'customers:read' },
        { route: 'products',   label: 'Products & Stock', icon: 'fa-box',                 perm: 'products:read' },
        { route: 'quotations', label: 'Quotations',       icon: 'fa-file-lines',          perm: 'docs:read' },
        { route: 'invoices',   label: 'GST Invoices',     icon: 'fa-file-invoice',        perm: 'docs:read' },
        { route: 'tickets',    label: 'Service Tickets',  icon: 'fa-screwdriver-wrench',  perm: 'tickets:read' },
        { route: 'contracts',  label: 'Warranty & AMC',   icon: 'fa-shield',       perm: 'contracts:read' },
        { route: 'team',       label: 'Team & Roles',     icon: 'fa-user-gear',           perm: 'users:manage' },
        { route: 'company',    label: 'Company Settings', icon: 'fa-building',            perm: 'settings:write' },
    ];
    const PAGES = {
        crm: dashboardPage, leads: leadsPage, customers: customersPage, products: productsPage,
        quotations: () => documentsPage('quotation'), invoices: () => documentsPage('invoice'),
        documents: printPage, tickets: ticketsPage, contracts: contractsPage, team: teamPage, company: companyPage,
    };

    const CATEGORIES   = ['ups', 'battery', 'inverter', 'accessory', 'service'];
    const HSN          = { ups: '8504', inverter: '8504', battery: '8507', accessory: '8544', service: '998713' };
    const TICKET_TYPES = ['repair', 'installation', 'amc_visit', 'battery_replacement', 'complaint'];
    const PRIORITIES   = ['emergency', 'high', 'standard'];
    const TICKET_STATUSES = ['open', 'in_progress', 'on_hold', 'resolved', 'closed'];
    const QUOTE_STATUSES  = ['draft', 'sent', 'accepted', 'rejected'];
    const SOURCES      = ['walk-in', 'phone', 'referral', 'website', 'indiamart', 'justdial', 'other'];
    const TONES = {
        red:   ['open', 'emergency', 'unpaid', 'expired'],
        amber: ['in_progress', 'high', 'partial', 'expiring', 'quoted', 'admin'],
        blue:  ['sent', 'contacted', 'sales', 'new'],
        green: ['resolved', 'paid', 'active', 'won', 'accepted', 'technician'],
    };

    const filters = { customer: 'all', newClientService: 'all', product: 'all', quotation: 'all', invoice: 'all', ticket: 'active', contract: 'all', unit: 'all', customerTab: 'contacts' };
    const search  = { customers: '', products: '' };
    const PAGE_SIZES = [10, 25, 50, 100];
    let _customersPerPage = 25;
    let _customersPage = 1;
    let _draft = null;       // quotation / invoice being edited: { hash, ... }
    let _unitPanel = '';     // open panel under a UPS row: "detail:<UPS id>" or "component:<UPS id>"
    let _formHash = null;    // route whose unsaved form is on screen and must not be repainted

    // ── Markup helpers ────────────────────────────────────
    const icon = (name) => `<i class="fa-solid ${name}" aria-hidden="true"></i>`;
    const opts = (values) => values.map((v) => [v, label(v)]);
    const view = () => document.getElementById('view-crm');

    function pill(value) {
        const tone = Object.keys(TONES).find((t) => TONES[t].includes(value)) || 'slate';
        return `<span class="badge crm-pill--${tone}">${esc(label(value))}</span>`;
    }

    function fmtDate(iso) {
        if (!iso) return '—';
        return new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)
            .toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    const fmtDateTime = (iso) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    const telLink = (phone) => `tel:${phone.replace(/[^\d+]/g, '')}`;
    const waLink  = (phone, text = '') => `https://wa.me/91${phone.replace(/\D/g, '').slice(-10)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

    /** `act` names a handler in ACTIONS. */
    function button(act, text, { id = '', ico = '', cls = 'btn-secondary btn-sm', title = '', disabled = false, expanded } = {}) {
        return `<button type="button" class="btn ${cls}" data-act="${act}" data-id="${esc(id)}"
            ${title ? `title="${esc(title)}" aria-label="${esc(title)}"` : ''} ${disabled ? 'disabled' : ''} ${expanded === undefined ? '' : `aria-expanded="${expanded}"`}>${ico ? icon(ico) : ''}${esc(text)}</button>`;
    }
    const iconButton = (act, id, ico, title) => button(act, '', { id, ico, title, cls: 'btn-ghost btn-icon btn-sm' });

    function link(hash, text, { ico = '', cls = 'btn btn-secondary btn-sm', title = '' } = {}) {
        return `<a class="${cls}" href="#${esc(hash)}" ${title ? `title="${esc(title)}" aria-label="${esc(title)}"` : ''}>${ico ? icon(ico) : ''}${esc(text)}</a>`;
    }

    function contactLinks(phone, { text = '', labels = false } = {}) {
        if (!phone) return '';
        const cls = labels ? 'btn btn-secondary btn-sm' : 'btn btn-secondary btn-icon btn-sm';
        return `<a class="${cls}" href="${esc(telLink(phone))}" aria-label="Call">${icon('fa-phone')}${labels ? 'Call' : ''}</a>
            <a class="${cls}" href="${esc(waLink(phone, text))}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp">${icon('fa-comment-dots')}${labels ? 'WhatsApp' : ''}</a>`;
    }

    function header(eyebrow, title, subtitle, actions = '') {
        return `<div class="view-header"><div>
            <p class="view-eyebrow">${esc(eyebrow)}</p>
            <h1 class="view-title">${esc(title)}</h1>
            ${subtitle ? `<div class="view-subtitle">${esc(subtitle)}</div>` : ''}
        </div><div class="view-actions">${actions}</div></div>`;
    }

    const page = (head, body) => `${head}<div class="crm-page">${body}</div>`;

    function chips(name, values, text = (v) => (v === 'all' ? 'All' : label(v))) {
        return `<div class="crm-chips">${values.map((v) => `<button type="button" class="filter-chip ${filters[name] === v ? 'active' : ''}"
            aria-pressed="${filters[name] === v}" data-act="filter" data-id="${name}:${v}">${esc(text(v))}</button>`).join('')}</div>`;
    }

    function searchBox(name, placeholder) {
        return `<input type="search" class="form-control crm-search" data-search="${name}" value="${esc(search[name])}" placeholder="${placeholder}" aria-label="${placeholder}">`;
    }

    function table(heads, rows, emptyTitle) {
        if (!rows.length) return `<div class="card">${UI.emptyState({ title: emptyTitle })}</div>`;
        return `<div class="card crm-table-wrap"><table class="crm-table">
            <thead><tr>${heads.map((h) => `<th scope="col">${h || '<span class="sr-only">Actions</span>'}</th>`).join('')}</tr></thead>
            <tbody>${rows.join('')}</tbody></table></div>`;
    }

    function selectHtml(attrs, options, value) {
        return `<select class="form-control" ${attrs}>${options.map(([v, t]) =>
            `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    }

    // ── Forms ─────────────────────────────────────────────
    // A field is [key, label, type, extra]; type is text (default), number, date, textarea or an options list.
    function fieldHtml([key, text, type = 'text', extra = {}], values) {
        const id = `crm-f-${key}`, value = values[key] ?? '';
        const attrs = `id="${id}" name="${key}" ${extra.required ? 'required' : ''} ${extra.placeholder ? `placeholder="${esc(extra.placeholder)}"` : ''} ${extra.pattern ? `pattern="${esc(extra.pattern)}"` : ''}`;
        // A saved value that is not in the list stays selectable, so saving the form never replaces it.
        const control = Array.isArray(type) ? selectHtml(attrs, !value || type.some(([v]) => v === String(value)) ? type : [...type, [value, value]], value)
            : type === 'textarea' ? `<textarea class="form-control" rows="2" ${attrs}>${esc(value)}</textarea>`
            : `<input class="form-control" type="${type}" ${type === 'number' ? `min="${extra.min ?? 0}" step="any"` : ''} ${attrs} value="${esc(value)}">`;
        return `<div class="form-group ${extra.wide ? 'crm-wide' : ''}">
            <label class="form-label" for="${id}">${esc(text)}${extra.required ? ' *' : ''}</label>${control}</div>`;
    }

    const fieldsHtml = (fields, values) => `<div class="crm-form-grid">${fields.map((f) => fieldHtml(f, values)).join('')}</div>`;

    function readFields(form, fields) {
        return Object.fromEntries(fields.map(([key, , type]) => {
            const raw = form.elements[key].value.trim();
            return [key, type === 'number' ? Number(raw) || 0 : raw];
        }));
    }

    /** Runs a save, keeping the form open and showing why if it fails. */
    async function attempt(btn, work) {
        if (btn) btn.disabled = true;
        try {
            await work();
            return true;
        } catch (e) {
            console.error('CRM:', e);
            UI.toast(e.message, 'error');
            return false;
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    function closeDialog() {
        document.getElementById('crmModalScrim').classList.remove('open');
    }

    function openDialog({ title, fields, values, before = '', after = '', saveLabel = 'Save', onSave }) {
        const form = document.getElementById('crmModalForm');
        document.getElementById('crmModalTitle').textContent = title;
        document.getElementById('crmModalBody').innerHTML = before + fieldsHtml(fields, values) + after;
        const saveBtn = document.getElementById('crmModalSave');
        saveBtn.textContent = saveLabel;
        saveBtn.disabled = false;
        form.onsubmit = async (e) => {
            e.preventDefault();
            if (saveBtn.disabled) return;
            const ok = await attempt(saveBtn, () => onSave(readFields(form, fields)));
            if (ok) { closeDialog(); paint(); }
        };
        document.getElementById('crmModalScrim').classList.add('open');
    }

    const customerOptions = () => [['', 'Choose customer'], ...D.db().customers.map((c) => [c.id, c.city ? `${c.name} — ${c.city}` : c.name])];

    // ── Command center ────────────────────────────────────
    function dashboardPage() {
        const d = D.dashboard(), month = d.monthly[5];
        const stat = (text, value, hint, ico, danger) => `<div class="dash-stat ${danger ? 'dash-stat--danger' : ''}">
            <span class="dash-stat-label">${text}</span><span class="dash-stat-icon">${icon(ico)}</span>
            <span class="dash-stat-value">${value}</span><span class="crm-stat-hint">${hint}</span></div>`;
        const list = (title, rows, none) => `<div class="dash-card"><h2 class="dash-card-label">${title}</h2>
            ${rows.length ? `<ul class="crm-list">${rows.join('')}</ul>` : `<p class="text-muted">${none}</p>`}</div>`;
        const row = (title, sub, end) => `<li><div><strong>${esc(title)}</strong><span>${esc(sub)}</span></div><b class="crm-mono">${esc(end)}</b></li>`;
        const maxSales = Math.max(...d.monthly.map((m) => m.sales), 1);
        const maxStage = Math.max(...d.pipeline.map((s) => s.value), 1);

        return page(header('Command Center', "Today's power grid", `Business snapshot for ${fmtDate(D.isoDate())}`,
            link('quotations/new', 'New quotation', { ico: 'fa-file-signature' }) +
            link('tickets/new', 'Log service call', { ico: 'fa-screwdriver-wrench', cls: 'btn btn-primary btn-sm' })), `
            <div class="dash-stats">
                ${stat('Sales this month', inr(month.sales), `${month.count} invoices`, 'fa-indian-rupee-sign')}
                ${stat('Outstanding', inr(d.outstanding), 'Unpaid + partial invoices', 'fa-triangle-exclamation')}
                ${stat('Open tickets', d.open_tickets, `${d.emergency_tickets} emergency`, 'fa-screwdriver-wrench', d.emergency_tickets > 0)}
                ${stat('Low stock', d.low_stock.length, 'At or below minimum', 'fa-box-open')}
                ${stat('AMC / warranty due', d.expiring.length, `${d.battery_due.length} battery replacements due`, 'fa-shield')}
            </div>
            <div class="dash-row">
                <div class="dash-card"><h2 class="dash-card-label">Sales, last 6 months</h2>
                    <p class="dash-card-sub">Invoice totals incl. GST</p>
                    <div class="dash-bars crm-bars">${d.monthly.map((m) => `<div class="dash-bar-col">
                        <span class="crm-bar-value">${inr(m.sales)}</span>
                        <div class="dash-bar-track"><div class="dash-bar-fill" style="height:${m.sales / maxSales * 100}%"></div></div>
                        <span class="dash-bar-label">${esc(m.name)}</span></div>`).join('')}</div></div>
                <div class="dash-card"><div class="dash-card-head"><h2 class="dash-card-label">Leads pipeline</h2><a href="#leads">Open board</a></div>
                    ${d.pipeline.map((s) => `<div class="crm-stage"><span>${esc(label(s.status))} · ${s.count}</span><b class="crm-mono">${inr(s.value)}</b>
                        <div class="progress-bar"><div class="progress-fill ${s.status === 'won' ? 'success' : 'warning'}" style="width:${s.value / maxStage * 100}%"></div></div></div>`).join('')}</div>
            </div>
            <div class="crm-cols-3">
                ${list('Renewals in 30 days', d.expiring.map((c) => row(customerName(c), `${label(c.kind)} · ${c.product_desc}`, `${c.days_left}d`)), 'Nothing expiring soon.')}
                ${list('Battery replacement due', d.battery_due.map((c) => row(customerName(c), c.product_desc, `${c.battery_age_months} mo`)), 'All battery banks are healthy.')}
                ${list('Low stock', d.low_stock.map((p) => row(p.name, `min ${p.min_stock}`, p.stock)), 'Stock levels are fine.')}
            </div>
            <div class="dash-card"><div class="dash-card-head"><h2 class="dash-card-label">Latest service calls</h2><a href="#tickets">All tickets</a></div>
                ${d.recent_tickets.length ? `<ul class="crm-list">${d.recent_tickets.map((t) => `<li><div><strong>${esc(t.number)} · ${esc(customerName(t))}</strong><span>${esc(t.issue)}</span></div>${pill(t.priority)}${pill(t.status)}</li>`).join('')}</ul>` : '<p class="text-muted">No service calls yet.</p>'}</div>`);
    }

    const customerName = (r) => D.find('customers', r.customer_id)?.name || 'Unknown customer';

    // ── Leads ─────────────────────────────────────────────
    function leadsPage() {
        const today = D.isoDate();
        const card = (l) => {
            const settled = ['won', 'lost'].includes(l.status);
            return `<article class="card crm-lead">
                <div class="crm-split"><strong>${esc(l.name)}</strong><b class="crm-mono">${inr(l.value)}</b></div>
                ${l.company ? `<p class="text-muted text-sm">${esc(l.company)}</p>` : ''}
                ${l.requirement ? `<p class="text-sm">${esc(l.requirement)}</p>` : ''}
                <p class="crm-meta"><span>${esc(l.source)}</span>
                    ${l.follow_up_date ? `<span class="${!settled && l.follow_up_date < today ? 'crm-danger' : ''}">${icon('fa-calendar')} ${fmtDate(l.follow_up_date)}</span>` : ''}
                    ${l.customer_id ? '<span class="crm-ok">Customer</span>' : ''}</p>
                <div class="crm-actions">${selectHtml(`data-change="lead-stage" data-id="${esc(l.id)}" aria-label="Stage"`, opts(D.STAGES), l.status)}
                    ${l.phone ? `<a class="btn btn-secondary btn-icon btn-sm" href="${esc(telLink(l.phone))}" aria-label="Call lead">${icon('fa-phone')}</a>` : ''}
                    ${iconButton('lead-edit', l.id, 'fa-pen', 'Edit lead')}</div>
                <div class="crm-actions">
                    ${can('docs:write') && !settled ? button('lead-quote', 'Quote', { id: l.id, ico: 'fa-file-signature', cls: 'btn-ghost btn-sm' }) : ''}
                    ${l.customer_id ? '' : button('lead-convert', 'To customer', { id: l.id, ico: 'fa-user-plus', cls: 'btn-ghost btn-sm' })}
                    ${iconButton('lead-delete', l.id, 'fa-trash', 'Delete lead')}</div>
            </article>`;
        };
        return page(header('Sales', 'Leads pipeline', 'Track every enquiry from first call to order.',
            button('lead-new', 'New enquiry', { ico: 'fa-plus', cls: 'btn-primary btn-sm' })), `
            <div class="crm-board">${D.STAGES.map((s) => {
                const items = D.db().leads.filter((l) => l.status === s);
                return `<section class="crm-column"><h2><span>${label(s)} ${items.length}</span><span class="crm-mono">${inr(items.reduce((a, l) => a + l.value, 0))}</span></h2>
                    ${items.map(card).join('')}</section>`;
            }).join('')}</div>`);
    }

    function leadDialog(lead) {
        openDialog({
            title: lead ? 'Edit lead' : 'New enquiry', saveLabel: 'Save lead',
            fields: [
                ['name', 'Name', 'text', { required: true, wide: true }], ['phone', 'Phone'], ['email', 'Email', 'email'], ['company', 'Company', 'text', { wide: true }],
                ['requirement', 'Requirement', 'textarea', { wide: true, placeholder: 'e.g. 3 kVA online UPS with 1 hr backup' }],
                ['value', 'Expected value (₹)', 'number'], ['follow_up_date', 'Follow-up date', 'date'],
                ['source', 'Source', opts(SOURCES)], ['status', 'Stage', opts(D.STAGES)], ['notes', 'Notes', 'textarea', { wide: true }],
            ],
            values: lead || { value: 0, source: 'walk-in', status: 'new' },
            onSave: async (f) => { await D.save('leads', lead?.id, f); UI.toast(lead ? 'Lead updated' : 'Lead added', 'success'); },
        });
    }

    // ── Customers ─────────────────────────────────────────
    const YES_NO = [['', 'Not set'], ['Yes', 'Yes'], ['No', 'No']];
    const choices = (values) => [['', 'Not set'], ...values.map((v) => [v, v])];
    const CLIENT_TYPES = ['ICS AMC', 'ICS Chargeable', 'New Client', 'Inactive'];
    const SERVICES_TAKEN = ['ICS AMC', 'ICS Chargeable', 'Other AMC', 'Other Chargeable'];
    // States and union territories
    const STATES = [
        'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
        'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
        'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
        'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
        'Uttarakhand', 'West Bengal',
    ];
    // UN members and observers, plus Kosovo and Taiwan
    const COUNTRIES = [
        'Afghanistan', 'Albania', 'Algeria', 'Andorra', 'Angola', 'Antigua and Barbuda', 'Argentina', 'Armenia', 'Australia',
        'Austria', 'Azerbaijan', 'Bahamas', 'Bahrain', 'Bangladesh', 'Barbados', 'Belarus', 'Belgium', 'Belize', 'Benin', 'Bhutan',
        'Bolivia', 'Bosnia and Herzegovina', 'Botswana', 'Brazil', 'Brunei', 'Bulgaria', 'Burkina Faso', 'Burundi', 'Cabo Verde',
        'Cambodia', 'Cameroon', 'Canada', 'Central African Republic', 'Chad', 'Chile', 'China', 'Colombia', 'Comoros',
        'Congo (Democratic Republic)', 'Congo (Republic)', 'Costa Rica', 'Côte d’Ivoire', 'Croatia', 'Cuba', 'Cyprus', 'Czechia',
        'Denmark', 'Djibouti', 'Dominica', 'Dominican Republic', 'Ecuador', 'Egypt', 'El Salvador', 'Equatorial Guinea', 'Eritrea',
        'Estonia', 'Eswatini', 'Ethiopia', 'Fiji', 'Finland', 'France', 'Gabon', 'Gambia', 'Georgia', 'Germany', 'Ghana', 'Greece',
        'Grenada', 'Guatemala', 'Guinea', 'Guinea-Bissau', 'Guyana', 'Haiti', 'Honduras', 'Hungary', 'Iceland', 'India',
        'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Israel', 'Italy', 'Jamaica', 'Japan', 'Jordan', 'Kazakhstan', 'Kenya', 'Kiribati',
        'Kosovo', 'Kuwait', 'Kyrgyzstan', 'Laos', 'Latvia', 'Lebanon', 'Lesotho', 'Liberia', 'Libya', 'Liechtenstein', 'Lithuania',
        'Luxembourg', 'Madagascar', 'Malawi', 'Malaysia', 'Maldives', 'Mali', 'Malta', 'Marshall Islands', 'Mauritania',
        'Mauritius', 'Mexico', 'Micronesia', 'Moldova', 'Monaco', 'Mongolia', 'Montenegro', 'Morocco', 'Mozambique', 'Myanmar',
        'Namibia', 'Nauru', 'Nepal', 'Netherlands', 'New Zealand', 'Nicaragua', 'Niger', 'Nigeria', 'North Korea',
        'North Macedonia', 'Norway', 'Oman', 'Pakistan', 'Palau', 'Palestine', 'Panama', 'Papua New Guinea', 'Paraguay', 'Peru',
        'Philippines', 'Poland', 'Portugal', 'Qatar', 'Romania', 'Russia', 'Rwanda', 'Saint Kitts and Nevis', 'Saint Lucia',
        'Saint Vincent and the Grenadines', 'Samoa', 'San Marino', 'Sao Tome and Principe', 'Saudi Arabia', 'Senegal', 'Serbia',
        'Seychelles', 'Sierra Leone', 'Singapore', 'Slovakia', 'Slovenia', 'Solomon Islands', 'Somalia', 'South Africa',
        'South Korea', 'South Sudan', 'Spain', 'Sri Lanka', 'Sudan', 'Suriname', 'Sweden', 'Switzerland', 'Syria', 'Taiwan',
        'Tajikistan', 'Tanzania', 'Thailand', 'Timor-Leste', 'Togo', 'Tonga', 'Trinidad and Tobago', 'Tunisia', 'Turkey',
        'Turkmenistan', 'Tuvalu', 'Uganda', 'Ukraine', 'United Arab Emirates', 'United Kingdom', 'United States', 'Uruguay',
        'Uzbekistan', 'Vanuatu', 'Vatican City', 'Venezuela', 'Vietnam', 'Yemen', 'Zambia', 'Zimbabwe',
    ];
    const CUSTOMER_FIELDS = [
        ['name', 'Client name', 'text', { required: true, wide: true }],
        ['address', 'Address', 'textarea', { wide: true }], ['city', 'City'], ['state', 'State', choices(STATES)], ['country', 'Country', choices(COUNTRIES)],
        ['client_type', 'Type of client', choices(CLIENT_TYPES)], ['service_taken', 'Services taken by client', choices(SERVICES_TAKEN)],
        ['gstin', 'GSTIN'], ['per_day_charges', 'Per day charges (₹)', 'number'],
        ['marketing_mail_type', 'Type of marketing mail sent'], ['hard_copy_courier', 'Hard copy courier', YES_NO],
        ['payment_process', 'Payment process', 'textarea', { wide: true }], ['bill_remarks', 'Bill related remarks', 'textarea', { wide: true }],
        ['visit_remarks', 'Visit related remarks', 'textarea', { wide: true }],
    ];

    /** Read-only list of label and value; empty values show a dash. */
    const detailsHtml = (rows) => `<dl class="crm-details">${rows.map(([text, value]) =>
        `<div><dt>${esc(text)}</dt><dd class="crm-pre">${esc(value || '—')}</dd></div>`).join('')}</dl>`;

    const matches = (record, keys, q) => keys.map((k) => record[k]).join(' ').toLowerCase().includes(q.trim().toLowerCase());

    function customersPage(id) {
        if (id) return customerPage(id);
        const isNew = filters.customer === 'New Client';
        const rows = D.db().customers.filter((c) => (filters.customer === 'all' || c.client_type === filters.customer) &&
            (!isNew || filters.newClientService === 'all' || c.service_taken === filters.newClientService) && matches(c, ['name', 'city', 'state', 'client_type'], search.customers));
        const pages = Math.max(1, Math.ceil(rows.length / _customersPerPage));
        _customersPage = Math.min(_customersPage, pages);       // deleting the last row of the last page steps back
        const start = (_customersPage - 1) * _customersPerPage;
        return page(header('Directory', 'Customers', "Our All Customers.",
            can('customers:write') ? button('customer-new', 'New customer', { ico: 'fa-plus', cls: 'btn-primary btn-sm' }) : ''),
            `<div class="crm-split">${chips('customer', ['all', ...CLIENT_TYPES])}${searchBox('customers', 'Search name, city, state, type…')}</div>` +
            (isNew ? chips('newClientService', ['all', 'Other AMC', 'Other Chargeable']) : '') +
            table(['Client name', 'City', 'State', 'Type of client', 'Services taken by client'], rows.slice(start, start + _customersPerPage).map((c) => `<tr>
                <td><a href="#customers/${esc(c.id)}"><strong>${esc(c.name)}</strong></a></td>
                ${['city', 'state', 'client_type', 'service_taken'].map((key) => `<td>${esc(c[key] || '—')}</td>`).join('')}</tr>`), 'No customers found') +
            (rows.length > PAGE_SIZES[0] ? `<nav class="crm-split" aria-label="Customer pages">
                <span class="text-sm text-muted" role="status">${start + 1}–${Math.min(start + _customersPerPage, rows.length)} of ${rows.length} customers</span>
                <div class="crm-actions"><label class="crm-actions text-sm">Rows per page ${selectHtml('data-change="customers-per-page"', PAGE_SIZES.map((n) => [n, n]), _customersPerPage)}</label>
                    ${button('customers-page', 'Previous', { id: _customersPage - 1, ico: 'fa-chevron-left', disabled: _customersPage === 1 })}
                    <span class="text-sm">Page ${_customersPage} of ${pages}</span>
                    ${button('customers-page', 'Next', { id: _customersPage + 1, ico: 'fa-chevron-right', disabled: _customersPage === pages })}</div></nav>` : ''));
    }

    // Already shown in the UPS row, so left out of its detail panel.
    const UNIT_ROW_KEYS = ['make', 'rating_kva', 'configuration', 'serial_no', 'location', 'ups_under'];

    function unitDetailHtml(c, u) {
        return detailsHtml([['Client name', c.name], ...UNIT_FIELDS.filter(([key]) => !UNIT_ROW_KEYS.includes(key)).flatMap(([key, text, type]) => {
            const row = [text, (Array.isArray(type) && type.find(([v]) => v && v === u[key])?.[1]) || u[key]];
            return key === 'batteries_per_bank' ? [row, ['Total batteries', totalBatteries(u)]] : [row];
        })]);
    }

    /** Components of one UPS. Those without an existing UPS are listed under every UPS, so they stay reachable. */
    function unitComponentsHtml(c, u, write) {
        const linked = (p) => c.products.some((unit) => unit.id === p.unit_id);
        return (write ? `<div class="crm-actions">${button('component-new', 'Add UPS component', { ico: 'fa-plus' })}</div>` : '') +
            table(['Material name', 'Make', 'Model', 'Quantity', 'Remark', ''], c.components.filter((p) => p.unit_id === u.id || !linked(p)).map((p) => `<tr>
            <td><strong>${esc(p.name)}</strong>${linked(p) ? '' : '<small>Not linked to a UPS</small>'}</td><td>${esc(p.make || '—')}</td><td>${esc(p.model || '—')}</td>
            <td class="crm-mono">${esc(p.quantity)}</td><td class="crm-pre">${esc(p.remarks || '—')}</td>
            <td><div class="crm-actions">${write ? iconButton('component-edit', p.id, 'fa-pen', 'Edit UPS component') + iconButton('component-delete', p.id, 'fa-trash', 'Delete UPS component') : ''}</div></td></tr>`), 'No UPS components yet');
    }

    function unitRowHtml(c, u, write) {
        const panels = { detail: unitDetailHtml, component: unitComponentsHtml };
        const open = Object.keys(panels).find((kind) => _unitPanel === `${kind}:${u.id}`);
        const toggle = (kind, text) => button('unit-panel', text, { id: `${kind}:${u.id}`, expanded: open === kind });
        return `<tr>
            <td><strong>${esc(u.make)}</strong><small>${esc(u.model)}</small></td>
            <td class="crm-mono">${esc(u.rating_kva || '—')}</td><td>${esc(u.configuration || '—')}</td><td class="crm-mono">${esc(u.serial_no || '—')}</td>
            <td>${esc(u.location || '—')}</td><td>${esc(u.ups_under || '—')}</td>
            <td><div class="crm-actions">${toggle('detail', 'UPS Detail')}${toggle('component', 'UPS Component')}
                ${write ? iconButton('unit-edit', u.id, 'fa-pen', 'Edit UPS') + iconButton('unit-delete', u.id, 'fa-trash', 'Delete UPS') : ''}</div></td></tr>
            ${open ? `<tr><td colspan="7">${panels[open](c, u, write)}</td></tr>` : ''}`;
    }

    function customerPage(id) {
        const c = D.find('customers', id);
        const back = link('customers', 'Customers', { ico: 'fa-arrow-left', cls: 'btn btn-ghost btn-sm' });
        if (!c) return page(header('Customer', 'Customer not found', '', back), '');
        const own = (name) => D.db()[name].filter((r) => r.customer_id === id);
        const docs = own('documents'), tickets = own('tickets'), contracts = own('contracts');
        const write = can('customers:write');
        const units = c.products.filter((u) => filters.unit === 'all' || u.ups_under === filters.unit);
        const contractTab = (kind, text) => {
            const rows = contracts.filter((k) => k.kind === kind);
            return [kind, `${text} (${rows.length})`, table(['Equipment', 'Ends', 'Status'], rows.map((k) => `<tr>
                <td>${esc(k.product_desc)}</td><td>${fmtDate(k.end_date)}</td><td>${pill(k.state)}</td></tr>`), `No ${text} records`)];
        };
        const tabs = [
            ['contacts', `Contact persons (${c.contacts.length})`, (write ? `<div class="crm-actions">${button('contact-new', 'Add contact person', { ico: 'fa-plus' })}</div>` : '') +
                table(['Name', 'Contact number', 'Mail ID', 'Marketing mail', 'For visit', 'For bill', 'For offer', 'Chargeable call', ''], c.contacts.map((p) => `<tr>
                    <td><strong>${esc(p.name)}</strong><small>${esc([p.position, p.department].filter(Boolean).join(' · '))}</small></td>
                    <td class="crm-mono">${esc(p.phone || '—')}</td><td>${p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : '—'}</td>
                    ${['marketing_mail', 'for_visit', 'for_bill', 'for_offer', 'chargeable_call'].map((key) => `<td>${esc(p[key] || '—')}</td>`).join('')}
                    <td><div class="crm-actions">${contactLinks(p.phone)}${write ? iconButton('contact-edit', p.id, 'fa-pen', 'Edit contact person') + iconButton('contact-delete', p.id, 'fa-trash', 'Delete contact person') : ''}</div></td></tr>`), 'No contact persons yet')],
            ['products', `UPS (${c.products.length})`, `<div class="crm-split">${chips('unit', Object.keys(UNIT_FILTERS), (v) => UNIT_FILTERS[v])}${write ? button('unit-new', 'Add UPS', { ico: 'fa-plus' }) : ''}</div>` +
                table(['Make', 'Rating (kVA)', 'Conf.', 'Sr. no.', 'UPS location', 'UPS under', ''], units.map((u) => unitRowHtml(c, u, write)), c.products.length ? 'No UPS found' : 'No UPS yet')],
            can('docs:read') && ['documents', `Quotes & invoices (${docs.length})`, table(['Type', 'Number', 'Date', 'Total', 'Status'], docs.map((d) => `<tr>
                <td>${label(d.doc_type)}</td><td><a class="crm-mono" href="#documents/${esc(d.id)}/print">${esc(d.number)}</a></td><td>${fmtDate(d.date)}</td>
                <td class="crm-mono">${inr(d.total)}</td><td>${pill(d.status)}</td></tr>`), 'No documents yet')],
            can('tickets:read') && ['tickets', `Service (${tickets.length})`, table(['Number', 'Issue', 'Logged', 'Status'], tickets.map((t) => `<tr>
                <td class="crm-mono">${esc(t.number)}</td><td>${esc(t.issue)}</td><td>${fmtDate(t.created_at)}</td><td>${pill(t.status)}</td></tr>`), 'No service tickets')],
            ...(can('contracts:read') ? [contractTab('warranty', 'Warranty'), contractTab('amc', 'AMC')] : []),
        ].filter(Boolean);
        const tab = tabs.find(([key]) => key === filters.customerTab) || tabs[0];

        return page(header('Customer', c.name, c.gstin ? `GSTIN ${c.gstin}` : '',
            back +
            (can('docs:write') ? link(`quotations/new?customer=${c.id}`, 'Quote', { ico: 'fa-file-signature', cls: 'btn btn-primary btn-sm' }) : '') +
            (can('tickets:manage') ? link(`tickets/new?customer=${c.id}`, 'Service call', { ico: 'fa-screwdriver-wrench' }) : '') +
            (write ? button('customer-edit', 'Edit', { id, ico: 'fa-pen' }) : '') +
            (can('customers:delete') ? iconButton('customer-delete', id, 'fa-trash', 'Delete customer') : '')), `
            <div class="crm-chips">${tabs.map(([key, text]) => `<button type="button" class="filter-chip ${key === tab[0] ? 'active' : ''}" aria-pressed="${key === tab[0]}" data-act="filter" data-id="customerTab:${key}">${esc(text)}</button>`).join('')}</div>
            ${tab[2]}
            <details class="card crm-client"><summary>Client details</summary>
                ${detailsHtml([
                    ['Address', c.address], ['City', c.city], ['State', c.state], ['Country', c.country], ['Type of client', c.client_type], ['Services taken by client', c.service_taken],
                    ['Per day charges', c.per_day_charges ? inr(c.per_day_charges, 2) : ''], ['Type of marketing mail sent', c.marketing_mail_type],
                    ['Payment process', c.payment_process], ['Hard copy courier', c.hard_copy_courier],
                    ['Bill related remarks', c.bill_remarks], ['Visit related remarks', c.visit_remarks],
                ])}</details>`);
    }

    const CONTACT_FIELDS = [
        ['name', 'Contact person name', 'text', { required: true, wide: true }], ['department', 'Department'], ['position', 'Position'],
        ['phone', 'Contact number', 'tel'], ['email', 'Mail ID', 'email'], ['marketing_mail', 'Marketing mail sent', YES_NO],
        ['for_visit', 'For visit', YES_NO], ['for_bill', 'For bill', YES_NO], ['for_offer', 'For offer', YES_NO], ['chargeable_call', 'Chargeable call', YES_NO],
    ];

    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const UPS_MAKES = ['Hitachi', 'Schneider', 'Emerson', 'Rielio', 'Numeric', 'ABB', 'Fuzi', 'Vertiv', 'Eton', 'DB Power', 'APC', 'Prostram', 'TMEIC',
        'Consul Neowatt', 'Sudhir', 'UTL'];
    const UPS_MODELS = ['I4', 'I4ET', 'I4+T', 'I4+D', 'I6S', 'I6M', 'I6ET', 'I6E', 'KVX1', 'DC UPS', 'HPI33', '11T', 'Libert NX', 'SuperD', 'Power Bank',
        'GXTMT+', 'Hipuls D', 'EXM', 'MST', '9395', '93E', 'LN3300', 'Easy 3S', 'Galaxy 5500', 'Infiniti', 'HP max', 'S410', 'DXRT15KS', '9E6KS', 'KUXI',
        'HS11', 'Pelican3000', 'KEOR-T', 'HPE33', 'Falcon X7'];
    const UPS_RATINGS = ['600VA', '1000VA', '1', '2', '2.5', '3', '4', '5', '6', '7.5', '8', '10', '12', '15', '18', '20', '25', '30', '35', '40', '50', '55',
        '60', '70', '75', '80', '90', '100', '120', '130', '150', '160', '200', '250', '300', '400', '500', '600', '800'];
    const UPS_CONFIGURATIONS = ['NA', 'SA', 'PR', 'HR', 'TR'];
    const UPS_UNDER = ['ICS AMC', 'Other AMC', 'ICS Chargeable', 'Other Chargeable', 'Off Condition', 'Sold', 'Office', 'Warranty', 'Ready For Sale'];
    // Filter chips of the UPS tab: saved 'UPS under' value to chip text.
    const UNIT_FILTERS = { all: 'All', 'ICS AMC': 'ICS AMC', 'ICS Chargeable': 'ICS Chargeable', 'Other AMC': 'Other AMC', 'Other Chargeable': 'Other Chargeable',
        Warranty: 'Under Warranty', 'Off Condition': 'Off Condition', 'Ready For Sale': 'Ready for Sale', Sold: 'Sold' };
    const CHARGER_VERSIONS = ['NA', '030', '031', '106', '108', '112', '130', '131', '139', '237', '246', '154', '3.5.7', '3.5.6'];
    const SYS_VERSIONS = ['NA', '020', '014', '607', '609', '610', '611', '614', '013', '605', '604', '503', '924', '208', '207', '010', '104', '927'];
    const PRC_VERSIONS = ['NA', '020', '005', '207', '010', '105'];
    const UI_VERSIONS = ['NA', '018', '022', '326', '014', '116', '004', '002', '1022', '107', '013', '102', '308', '061', '059', '058', '074', '079', '1306',
        '062', '056', '33', '5.08', '35', '5.11', '005', '6.08', '001', '006', '7.08', '204', '076', '320', '1031', '008', 'V.3.50-3.65', 'V.3.5.6-3.6.1', '104'];
    const BATTERY_TYPES = ['SMF', 'Ni-Cd'];
    const BATTERY_MAKES = ['Exide', 'Quanta', 'HBL'];
    const BATTERY_AH = ['NA', '7 AH', '9 AH', '10 AH', '12 AH', '18 AH', '26 AH', '30 AH', '42 AH', '45 AH', '50 AH', '65 AH', '69 AH', '75 AH', '76 AH',
        '80 AH', '84 AH', '94 AH', '100 AH', '110 AH', '120 AH', '130 AH', '150 AH', '160 AH', '180 AH', '200 AH', '230 AH', '245 AH', '265 AH', '353 AH'];
    const BATTERY_BANKS = ['1', '2', '3', '4'];
    const BATTERIES_PER_BANK = ['3', '6', '8', '10', '16', '20', '25', '26', '28', '29', '30', '31', '32', '34', '36', '38', '40', '41', '42', '44', '46',
        '50', '89', '93', '96', '165', '180', '277'];
    // Equipment installed at the customer's site, unlike the stock catalogue under Products & Stock.
    const UNIT_FIELDS = [
        ['make', 'Make', choices(UPS_MAKES), { required: true }], ['model', 'Model', choices(UPS_MODELS)],
        ['rating_kva', 'Rating (kVA)', choices(UPS_RATINGS)], ['configuration', 'Conf.', choices(UPS_CONFIGURATIONS)],
        ['serial_no', 'Sr. no.'], ['location', 'UPS location'], ['ups_under', 'UPS under', choices(UPS_UNDER)], ['charger', 'Chg', choices(CHARGER_VERSIONS)],
        ['sys_sc_cpu1', 'Sys SC CPU1', choices(SYS_VERSIONS)], ['prc_cpu2', 'PRC CPU2', choices(PRC_VERSIONS)], ['ui', 'UI', choices(UI_VERSIONS)],
        ['battery_type', 'Batt. type', choices(BATTERY_TYPES)], ['battery_make', 'Batt. make', choices(BATTERY_MAKES)], ['battery_ah', 'AH rating', choices(BATTERY_AH)],
        ['battery_banks', 'No. of banks', choices(BATTERY_BANKS)], ['batteries_per_bank', 'Batt. in 1 bank', choices(BATTERIES_PER_BANK)], ['battery_code', 'Battery code'],
        ['expire_year', 'Expire year', 'text', { pattern: '[0-9]{4}', placeholder: 'e.g. 2028' }],
        ['expire_month', 'Expire month', [['', 'Not set'], ...MONTHS.map((name, i) => [String(i + 1), name])]],
    ];
    const totalBatteries = (u) => u.battery_banks * u.batteries_per_bank;

    const COMPONENT_FIELDS = [
        ['name', 'Material name', 'text', { required: true, wide: true, placeholder: 'e.g. Fan, PCB, Capacitor' }], ['make', 'Make'], ['model', 'Model'],
        ['quantity', 'Quantity', 'number'], ['remarks', 'Remark', 'textarea', { wide: true }],
    ];

    /** The customer whose page is open. */
    const openCustomer = () => D.find('customers', routeParts()[1]);

    function contactDialog(contactId) {
        const customer = openCustomer();
        openDialog({
            title: contactId ? 'Edit contact person' : 'New contact person', saveLabel: 'Save contact',
            fields: CONTACT_FIELDS,
            values: customer.contacts.find((p) => p.id === contactId) || {},
            onSave: async (f) => { await D.saveCustomerEntry(customer.id, 'contacts', contactId, f); UI.toast(contactId ? 'Contact person updated' : 'Contact person added', 'success'); },
        });
    }

    function unitDialog(unitId) {
        const customer = openCustomer();
        openDialog({
            title: `${unitId ? 'Edit UPS' : 'New UPS'} · ${customer.name}`, saveLabel: 'Save UPS',
            fields: UNIT_FIELDS,
            values: customer.products.find((u) => u.id === unitId) || {},
            after: '<p>Total batteries: <b class="crm-mono" id="crmTotalBatteries"></b></p>',
            onSave: async (f) => { await D.saveCustomerEntry(customer.id, 'products', unitId, f); UI.toast(unitId ? 'UPS updated' : 'UPS added', 'success'); },
        });
        const { battery_banks, batteries_per_bank } = document.getElementById('crmModalForm').elements;
        const sync = () => { document.getElementById('crmTotalBatteries').textContent = battery_banks.value * batteries_per_bank.value; };
        [battery_banks, batteries_per_bank].forEach((el) => el.addEventListener('input', sync));
        sync();
    }

    function componentDialog(componentId) {
        const customer = openCustomer(), unit_id = _unitPanel.split(':')[1];
        openDialog({
            title: componentId ? 'Edit UPS component' : 'New UPS component', saveLabel: 'Save component',
            fields: COMPONENT_FIELDS,
            values: customer.components.find((p) => p.id === componentId) || { quantity: 1 },
            onSave: async (f) => { await D.saveCustomerEntry(customer.id, 'components', componentId, { ...f, unit_id }); UI.toast(componentId ? 'UPS component updated' : 'UPS component added', 'success'); },
        });
    }

    function deleteCustomerEntry(list, id, message) {
        const customer = openCustomer();
        confirmDelete(message, () => D.removeCustomerEntry(customer.id, list, id));
    }

    function customerDialog(customer, onSaved = () => {}) {
        openDialog({
            title: customer ? 'Edit customer' : 'New customer', saveLabel: 'Save customer',
            fields: CUSTOMER_FIELDS,
            values: customer || { state: D.db().settings.state },
            onSave: async (f) => { onSaved(await D.save('customers', customer?.id, f)); UI.toast(customer ? 'Customer updated' : 'Customer added', 'success'); },
        });
        const { client_type, per_day_charges } = document.getElementById('crmModalForm').elements;
        // Disabled, not cleared: a charge already saved survives a change of client type.
        const sync = () => { per_day_charges.disabled = !['ICS Chargeable', 'New Client'].includes(client_type.value); };
        client_type.addEventListener('change', sync);
        sync();
    }

    // ── Products ──────────────────────────────────────────
    function productsPage() {
        const all = D.db().products, write = can('products:write');
        const rows = all.filter((p) => (filters.product === 'all' || p.category === filters.product) && matches(p, ['name', 'sku', 'brand', 'capacity'], search.products));
        const value = all.filter((p) => p.category !== 'service').reduce((a, p) => a + p.price * Math.max(p.stock, 0), 0);
        return page(header('Inventory', 'Products & stock', `Stock value (at list price): ${inr(value)}`,
            write ? button('product-new', 'New product', { ico: 'fa-plus', cls: 'btn-primary btn-sm' }) : ''),
            `<div class="crm-split">${chips('product', ['all', ...CATEGORIES])}${searchBox('products', 'Search products')}</div>` +
            table(['Product', 'HSN', 'Price', 'GST', 'Stock', ''], rows.map((p) => `<tr>
                <td><strong>${esc(p.name)}</strong><small>${esc([p.sku, p.brand, p.capacity].filter(Boolean).join(' · '))}</small></td>
                <td class="crm-mono">${esc(p.hsn)}</td><td class="crm-mono">${inr(p.price)}</td><td class="crm-mono">${p.gst_rate}%</td>
                <td>${p.category === 'service' ? '<span class="text-muted">n/a</span>' : `<div class="crm-actions">
                    ${write ? button('stock-down', '', { id: p.id, ico: 'fa-minus', title: 'Decrease stock', cls: 'btn-secondary btn-icon btn-sm', disabled: p.stock <= 0 }) : ''}
                    <b class="crm-mono ${D.isLowStock(p) ? 'crm-danger' : ''}">${p.stock}</b>
                    ${write ? button('stock-up', '', { id: p.id, ico: 'fa-plus', title: 'Increase stock', cls: 'btn-secondary btn-icon btn-sm' }) : ''}</div>`}</td>
                <td><div class="crm-actions">${write ? iconButton('product-edit', p.id, 'fa-pen', 'Edit product') : ''}
                    ${can('products:delete') ? iconButton('product-delete', p.id, 'fa-trash', 'Delete product') : ''}</div></td></tr>`), 'No products'));
    }

    function productDialog(product) {
        openDialog({
            title: product ? 'Edit product' : 'New product', saveLabel: 'Save product',
            fields: [
                ['name', 'Name', 'text', { required: true, wide: true, placeholder: 'e.g. Online UPS 3 kVA' }], ['category', 'Category', opts(CATEGORIES)], ['sku', 'SKU'],
                ['brand', 'Brand'], ['capacity', 'Capacity (kVA / Ah)'], ['hsn', 'HSN / SAC'], ['gst_rate', 'GST rate', [0, 5, 12, 18, 28].map((g) => [g, `${g}%`])],
                ['price', 'Price (₹, excl. GST)', 'number'], ['stock', 'Stock', 'number', { min: product ? Math.min(0, product.stock) : 0 }], ['min_stock', 'Min. stock alert', 'number'],
            ],
            values: product || { category: 'ups', hsn: HSN.ups, gst_rate: 18, price: 0, stock: 0, min_stock: 0 },
            onSave: async (f) => {
                f.gst_rate = Number(f.gst_rate);
                // Left untouched, stock must not overwrite a sale made while the form was open.
                if (product && f.stock === product.stock) delete f.stock;
                await D.save('products', product?.id, f);
                UI.toast(product ? 'Product updated' : 'Product added', 'success');
            },
        });
        const form = document.getElementById('crmModalForm');
        form.elements.category.addEventListener('change', (e) => { form.elements.hsn.value = HSN[e.target.value]; });
    }

    // ── Quotations and invoices ───────────────────────────
    function documentsPage(type) {
        const isQ = type === 'quotation', write = can('docs:write');
        const [action] = routeParts().slice(1);
        if (action === 'new') return write ? editorPage(type) : noAccess();
        const rows = D.db().documents.filter((d) => d.doc_type === type && (filters[type] === 'all' || d.status === filters[type]));
        const total = rows.reduce((a, d) => a + d.total, 0), due = rows.reduce((a, d) => a + d.total - d.amount_paid, 0);
        return page(header(isQ ? 'Sales' : 'Billing', isQ ? 'Quotations' : 'GST invoices',
            isQ ? `${rows.length} quotations · ${inr(total)} quoted` : `${rows.length} invoices · ${inr(total)} billed · ${inr(due)} outstanding`,
            write ? link(`${type}s/new`, `New ${type}`, { ico: 'fa-plus', cls: 'btn btn-primary btn-sm' }) : ''),
            chips(type, ['all', ...(isQ ? QUOTE_STATUSES : ['unpaid', 'partial', 'paid'])]) +
            table(['Number', 'Customer', 'Date', 'Total', 'Status', ''], rows.map((d) => `<tr>
                <td class="crm-mono"><strong>${esc(d.number)}</strong></td>
                <td><a href="#customers/${esc(d.customer_id)}">${esc(d.customer.name)}</a><small>${d.items.length} item${d.items.length === 1 ? '' : 's'} · ${d.tax_mode === 'intra' ? 'CGST+SGST' : 'IGST'}</small></td>
                <td>${fmtDate(d.date)}</td>
                <td class="crm-mono"><strong>${inr(d.total)}</strong>${d.status === 'partial' ? `<small>due ${inr(d.total - d.amount_paid)}</small>` : ''}</td>
                <td>${isQ && write && !d.converted_invoice_id ? selectHtml(`data-change="quote-status" data-id="${esc(d.id)}" aria-label="Status"`, opts(QUOTE_STATUSES), d.status) : pill(d.status)}</td>
                <td><div class="crm-actions">
                    ${link(`documents/${d.id}/print`, '', { ico: 'fa-print', title: 'Print', cls: 'btn btn-ghost btn-icon btn-sm' })}
                    ${isQ && write ? (d.converted_invoice_id ? '<span class="crm-ok">Invoiced</span>' :
                        link(`documents/${d.id}/edit`, '', { ico: 'fa-pen', title: 'Edit', cls: 'btn btn-ghost btn-icon btn-sm' }) +
                        button('doc-convert', 'Invoice', { id: d.id, ico: 'fa-right-left' })) : ''}
                    ${!isQ && write && d.status !== 'paid' ? button('doc-pay', 'Payment', { id: d.id, ico: 'fa-indian-rupee-sign' }) : ''}
                    ${can('docs:delete') ? iconButton('doc-delete', d.id, 'fa-trash', 'Delete') : ''}</div></td></tr>`), `No ${type}s yet`));
    }

    const blankItem = () => ({ product_id: '', description: '', hsn: '', qty: 1, rate: 0, discount_pct: 0, gst_rate: 18 });

    function gstModeFor(customerId, fallback) {
        const state = D.find('customers', customerId)?.state?.trim().toLowerCase();
        return state ? (state === D.db().settings.state.trim().toLowerCase() ? 'intra' : 'inter') : fallback;
    }

    function editorPage(type, existing = null) {
        if (_draft?.hash !== location.hash) {
            const params = new URLSearchParams(location.hash.split('?')[1]);
            const customer_id = existing?.customer_id || params.get('customer') || '';
            const first = blankItem();
            if (params.get('desc')) Object.assign(first, { description: params.get('desc'), hsn: HSN.service, rate: Number(params.get('rate')) || 0 });
            _draft = {
                hash: location.hash, id: existing?.id, number: existing?.number, doc_type: type, customer_id,
                date: existing?.date || D.isoDate(), due_date: existing?.due_date || '', notes: existing?.notes || '',
                tax_mode: existing?.tax_mode || gstModeFor(customer_id, 'intra'),
                items: existing ? existing.items.map((it) => ({ ...blankItem(), ...it })) : [first],
            };
        }
        _formHash = location.hash;
        const f = _draft, isInvoice = type === 'invoice';
        const products = [['', 'Pick from catalogue (optional)'], ...D.db().products.map((p) => [p.id, `${[p.name, p.capacity].filter(Boolean).join(' · ')} — ${inr(p.price)}`])];
        const input = (i, key, text, kind = 'number') => `<div class="form-group"><label class="form-label" for="crm-l-${i}-${key}">${text}</label>
            <input class="form-control" id="crm-l-${i}-${key}" data-line="${i}" data-key="${key}" type="${kind}" ${kind === 'number' ? 'min="0" step="any"' : ''} ${key === 'discount_pct' ? 'max="100"' : ''} value="${esc(f.items[i][key])}"></div>`;

        return page(header(existing ? `Editing ${f.number}` : 'Billing', existing ? 'Edit quotation' : `New ${isInvoice ? 'GST invoice' : 'quotation'}`,
            isInvoice ? 'Saving an invoice deducts the listed products from stock.' : '', link(`${type}s`, 'Cancel', { cls: 'btn btn-ghost btn-sm' })), `
            <div class="crm-editor"><div class="crm-stack">
                <div class="dash-card"><div class="crm-form-grid">
                    <div class="form-group crm-wide"><label class="form-label" for="crm-d-customer">Customer *</label><div class="crm-actions">
                        ${selectHtml(`id="crm-d-customer" data-doc="customer_id" ${existing ? 'disabled' : ''}`, customerOptions(), f.customer_id)}
                        ${existing || !can('customers:write') ? '' : button('editor-customer', '', { ico: 'fa-user-plus', title: 'New customer' })}</div></div>
                    <div class="form-group"><label class="form-label" for="crm-d-date">Date *</label><input class="form-control" type="date" id="crm-d-date" data-doc="date" value="${esc(f.date)}"></div>
                    <div class="form-group"><label class="form-label" for="crm-d-due">${isInvoice ? 'Due date' : 'Valid until'}</label><input class="form-control" type="date" id="crm-d-due" data-doc="due_date" value="${esc(f.due_date)}"></div>
                    <div class="form-group crm-wide"><label class="form-label" for="crm-d-tax">GST type</label>
                        ${selectHtml('id="crm-d-tax" data-doc="tax_mode"', [['intra', 'CGST + SGST (customer in same state)'], ['inter', 'IGST (inter-state supply)']], f.tax_mode)}</div>
                </div></div>
                <div class="dash-card"><div class="dash-card-head"><h2 class="dash-card-label">Line items</h2>${button('line-add', 'Add item', { ico: 'fa-plus' })}</div>
                    ${f.items.map((it, i) => `<fieldset class="crm-line"><legend class="sr-only">Item ${i + 1}</legend>
                        <div class="crm-actions">${selectHtml(`data-line="${i}" data-key="product_id" aria-label="Product"`, products, it.product_id)}
                            ${button('line-remove', '', { id: i, ico: 'fa-trash', title: 'Remove item', cls: 'btn-ghost btn-icon btn-sm', disabled: f.items.length === 1 })}</div>
                        <input class="form-control" data-line="${i}" data-key="description" placeholder="Description *" aria-label="Description" value="${esc(it.description)}">
                        <div class="crm-line-grid">${input(i, 'hsn', 'HSN', 'text')}${input(i, 'qty', 'Qty')}${input(i, 'rate', 'Rate ₹')}${input(i, 'discount_pct', 'Disc %')}${input(i, 'gst_rate', 'GST %')}
                            <div class="form-group"><span class="form-label">Amount</span><b class="crm-mono" data-amount="${i}"></b></div></div></fieldset>`).join('')}
                    <div class="form-group"><label class="form-label" for="crm-d-notes">Notes / terms for this document</label><textarea class="form-control" rows="2" id="crm-d-notes" data-doc="notes">${esc(f.notes)}</textarea></div>
                </div></div>
                <div class="dash-card crm-summary"><h2 class="dash-card-label">Summary</h2><dl id="crmTotals"></dl>
                    ${button('doc-save', existing ? 'Save changes' : `Create ${type}`, { cls: 'btn-primary btn-lg' })}</div>
            </div>`);
    }

    const lineAmount = (it) => it.qty * it.rate * (1 - it.discount_pct / 100);
    const totalRows = (t, mode) => [['Taxable value', t.taxable], ...(mode === 'intra' ? [['CGST', t.cgst], ['SGST', t.sgst]] : [['IGST', t.igst]]), ['Round off', t.round_off]];
    const dlRow = ([k, v], cls = '') => `<div class="${cls}"><dt>${k}</dt><dd class="crm-mono">${inr(v, 2)}</dd></div>`;

    /** Refresh the figures without repainting, so typing keeps its focus. */
    function updateTotals() {
        const box = document.getElementById('crmTotals');
        if (!box) return;
        const t = D.computeTotals(_draft.items, _draft.tax_mode);
        box.innerHTML = [['Subtotal', t.subtotal], ['Discount', -t.discount], ...totalRows(t, _draft.tax_mode)].map((r) => dlRow(r)).join('') + dlRow(['Grand total', t.total], 'crm-total');
        _draft.items.forEach((it, i) => { view().querySelector(`[data-amount="${i}"]`).textContent = inr(lineAmount(it), 2); });
    }

    function onEditorInput(el) {
        const { doc, line, key } = el.dataset;
        if (doc) {
            _draft[doc] = el.value;
            if (doc === 'customer_id') { _draft.tax_mode = gstModeFor(el.value, _draft.tax_mode); document.getElementById('crm-d-tax').value = _draft.tax_mode; }
        } else {
            const item = _draft.items[line];
            item[key] = el.type === 'number' ? Number(el.value) || 0 : el.value;
            const p = key === 'product_id' && D.find('products', el.value);
            if (p) {
                Object.assign(item, { description: p.brand ? `${p.name} (${p.brand})` : p.name, hsn: p.hsn, rate: p.price, gst_rate: p.gst_rate });
                paint();
                return;
            }
        }
        updateTotals();
    }

    function draftProblem({ customer_id, date, items }) {
        if (!customer_id) return 'Choose a customer.';
        if (!date) return 'Enter a date.';
        if (items.some((it) => !it.description.trim())) return 'Every line item needs a description.';
        if (items.some((it) => !(it.qty > 0))) return 'Every quantity must be above zero.';
        if (items.some((it) => it.rate < 0 || it.gst_rate < 0 || it.discount_pct < 0 || it.discount_pct > 100)) return 'Rates cannot be negative, and discount cannot be above 100%.';
        return '';
    }

    async function saveDraft(btn) {
        const problem = draftProblem(_draft);
        if (problem) { UI.toast(problem, 'error'); return; }
        await attempt(btn, async () => {
            const { hash, id, number, ...fields } = _draft;
            const d = await D.saveDocument(id, fields);
            _draft = null;
            UI.toast(`${label(d.doc_type)} ${d.number} saved`, 'success');
            location.hash = `#documents/${d.id}/print`;
        });
    }

    function paymentDialog(d) {
        openDialog({
            title: `Record payment · ${d.number}`, saveLabel: 'Save payment',
            before: `<p>Invoice total: <b class="crm-mono">${inr(d.total)}</b><br>Already received: <b class="crm-mono">${inr(d.amount_paid, 2)}</b></p>`,
            fields: [['amount', 'Amount received now (₹)', 'number', { required: true, wide: true }]],
            values: { amount: Math.round((d.total - d.amount_paid) * 100) / 100 },
            onSave: async ({ amount }) => { const saved = await D.recordPayment(d.id, amount); UI.toast(`${saved.number}: ${label(saved.status)}`, 'success'); },
        });
    }

    function printPage(id, action) {
        const d = D.find('documents', id);
        if (!d) return page(header('Billing', 'Document not found', '', link('quotations', 'Quotations')), '');
        if (action === 'edit' && d.doc_type === 'quotation' && !d.converted_invoice_id) return can('docs:write') ? editorPage('quotation', d) : noAccess();
        const s = D.db().settings, c = d.customer, isInv = d.doc_type === 'invoice';
        const company = s.company_name || 'Your business name';
        const message = `Dear ${c.name}, your ${d.doc_type} ${d.number} for ${inr(d.total)} from ${company}. Thank you!`;
        const line = (text, cls = '') => (text ? `<p class="${cls}">${esc(text)}</p>` : '');
        return `<div class="view-header crm-no-print">${link(`${d.doc_type}s`, 'Back', { ico: 'fa-arrow-left', cls: 'btn btn-ghost btn-sm' })}<div class="view-actions">
                ${s.company_name ? '' : link('company', 'Add your business details', { ico: 'fa-building' })}
                ${c.phone ? `<a class="btn btn-secondary btn-sm" target="_blank" rel="noopener noreferrer" href="${esc(waLink(c.phone, message))}">${icon('fa-comment-dots')}Share on WhatsApp</a>` : ''}
                ${button('print', 'Print / Save PDF', { ico: 'fa-print', cls: 'btn-primary btn-sm' })}</div></div>
            <div class="crm-page"><article class="crm-sheet">
                <header><div><h2>${esc(company)}</h2>${line(s.tagline)}${line(s.address, 'crm-pre')}${line([s.phone, s.email].filter(Boolean).join(' · '))}${line(s.gstin && `GSTIN: ${s.gstin}`)}</div>
                    <div class="crm-sheet-right"><h2>${isInv ? 'TAX INVOICE' : 'QUOTATION'}</h2><p class="crm-mono"><b>${esc(d.number)}</b></p><p>Date: ${fmtDate(d.date)}</p>
                        ${d.due_date ? `<p>${isInv ? 'Due' : 'Valid till'}: ${fmtDate(d.due_date)}</p>` : ''}<p>Place of supply: ${esc(c.state || s.state)}</p></div></header>
                <section><h3>Bill to</h3><p><b>${esc(c.name)}</b></p>${c.company !== c.name ? line(c.company) : ''}${line([c.address, c.city, c.state].filter(Boolean).join(', '))}${line(c.phone && `Ph: ${c.phone}`)}${line(c.gstin && `GSTIN: ${c.gstin}`)}</section>
                <table><thead><tr><th>#</th><th>Description</th><th>HSN</th><th>Qty</th><th>Rate</th><th>Disc</th><th>GST</th><th>Amount</th></tr></thead>
                    <tbody>${d.items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.description)}</td><td>${esc(it.hsn)}</td><td>${it.qty}</td><td>${inr(it.rate, 2)}</td><td>${it.discount_pct ? `${it.discount_pct}%` : '—'}</td><td>${it.gst_rate}%</td><td>${inr(lineAmount(it), 2)}</td></tr>`).join('')}</tbody></table>
                <section class="crm-sheet-totals"><div><h3>Amount in words</h3><p>${D.amountInWords(d.total)}</p>${s.bank_details ? `<h3>Bank details</h3>${line(s.bank_details, 'crm-pre')}` : ''}</div>
                    <dl>${totalRows(d, d.tax_mode).map((r) => dlRow(r)).join('')}${dlRow(['Total', d.total], 'crm-total')}
                        ${isInv && d.amount_paid > 0 ? dlRow(['Received', d.amount_paid]) + dlRow(['Balance due', d.total - d.amount_paid]) : ''}</dl></section>
                <footer><div>${d.notes || s.terms ? `<h3>Terms &amp; conditions</h3>${line(d.notes || s.terms, 'crm-pre')}` : ''}</div><p class="crm-sign">For ${esc(company)}<br>Authorised signatory</p></footer>
            </article></div>`;
    }

    // ── Service tickets ───────────────────────────────────
    function ticketsPage(action) {
        const manage = can('tickets:manage'), all = can('tickets:close'), f = filters.ticket;
        if (action === 'new' && manage) {
            const customer = new URLSearchParams(location.hash.split('?')[1]).get('customer') || '';
            history.replaceState(null, '', '#tickets');
            // After this paint: the dialog must open over the list, not before it exists.
            setTimeout(() => ticketDialog(null, customer));
        }
        const rows = D.db().tickets.filter((t) => (all || t.assigned_to === D.me().id) &&
            (f === 'all' || (f === 'active' ? D.isActiveTicket(t) : t.status === f)));
        return page(header('Service desk', all ? 'Service tickets' : 'My jobs',
            manage ? 'Log complaints, assign technicians, track every visit.' : all ? 'Track every job and close it once it is resolved.' : 'Jobs assigned to you. Open a job to update it.',
            manage ? button('ticket-new', 'Log service call', { ico: 'fa-plus', cls: 'btn-primary btn-sm' }) : ''),
            chips('ticket', ['active', 'all', ...TICKET_STATUSES]) +
            (rows.length ? `<div class="crm-cards">${rows.map((t) => {
                const tech = D.find('users', t.assigned_to), phone = D.customerPhone(D.find('customers', t.customer_id));
                return `<article class="card crm-ticket ${t.priority === 'emergency' && D.isActiveTicket(t) ? 'crm-ticket--emergency' : ''}">
                    <div class="crm-split"><b class="crm-mono">${esc(t.number)}</b><span>${pill(t.priority)} ${pill(t.status)}</span></div>
                    <strong>${esc(customerName(t))}</strong><p class="text-sm">${esc(t.issue)}</p>
                    <p class="crm-meta"><span>${label(t.type)}</span>${t.product_desc ? `<span>${esc(t.product_desc)}</span>` : ''}${t.scheduled_date ? `<span>${icon('fa-calendar')} ${fmtDate(t.scheduled_date)}</span>` : ''}</p>
                    <div class="crm-split"><span class="text-sm">${tech ? esc(tech.name || tech.email) : t.assigned_to ? 'Assigned' : 'Unassigned'}</span><div class="crm-actions">
                        ${phone ? `<a class="btn btn-secondary btn-icon btn-sm" href="${esc(telLink(phone))}" aria-label="Call customer">${icon('fa-phone')}</a>` : ''}
                        ${manage ? iconButton('ticket-edit', t.id, 'fa-pen', 'Edit ticket') + iconButton('ticket-delete', t.id, 'fa-trash', 'Delete ticket') : ''}
                        ${all || t.status !== 'closed' ? button('ticket-work', 'Update', { id: t.id, cls: 'btn-primary btn-sm' }) : ''}</div></div></article>`;
            }).join('')}</div>` : `<div class="card">${UI.emptyState({ title: all ? 'No tickets here' : 'No jobs assigned', body: all ? '' : 'New jobs from your admin will appear here.' })}</div>`));
    }

    function ticketDialog(ticket, customerId = '') {
        const techs = D.db().users.filter((u) => u.role === 'technician' || u.id === ticket?.assigned_to);
        openDialog({
            title: ticket ? `Edit ${ticket.number}` : 'Log service call', saveLabel: 'Save ticket',
            fields: [
                ['customer_id', 'Customer', customerOptions(), { required: true, wide: true }], ['issue', 'Issue / complaint', 'textarea', { required: true, wide: true }],
                ['product_desc', 'Product', 'text', { placeholder: 'e.g. Online UPS 3 kVA' }], ['serial_no', 'Serial no.'],
                ['type', 'Type', opts(TICKET_TYPES)], ['priority', 'Priority', opts(PRIORITIES)],
                ['assigned_to', 'Assign technician', [['', 'Unassigned'], ...techs.map((u) => [u.id, u.name || u.email])]], ['scheduled_date', 'Visit date', 'date'],
                ...(ticket ? [['status', 'Status', opts(TICKET_STATUSES)]] : []),
            ],
            values: ticket || { customer_id: customerId, type: 'repair', priority: 'standard' },
            after: techs.length ? '' : '<p class="form-hint">No technicians yet. Set a team member to Technician in Team &amp; Roles.</p>',
            onSave: async (f) => { const t = await D.saveTicket(ticket?.id, f); UI.toast(ticket ? `${t.number} updated` : `Ticket ${t.number} logged`, 'success'); },
        });
    }

    function workDialog(t) {
        const c = D.find('customers', t.customer_id), address = [c?.address, c?.city, c?.state].filter(Boolean).join(', ');
        openDialog({
            title: `${t.number} · ${customerName(t)}`, saveLabel: 'Update job',
            before: `<p>${esc(t.issue)}</p><div class="crm-actions">${contactLinks(D.customerPhone(c), { labels: true, text: `Hello, this is regarding your service request ${t.number}.` })}
                ${address ? `<a class="btn btn-secondary btn-sm" target="_blank" rel="noopener noreferrer" href="https://maps.google.com/?q=${encodeURIComponent(address)}">${icon('fa-location-dot')}Map</a>` : ''}</div>`,
            fields: [
                ['status', 'Status', opts(TICKET_STATUSES.filter((s) => s !== 'closed' || can('tickets:close'))), { wide: true }], ['diagnosis', 'Diagnosis', 'textarea', { wide: true, placeholder: 'What did you find?' }],
                ['parts_replaced', 'Parts replaced', 'text', { wide: true, placeholder: 'e.g. 4 x 12V 42Ah SMF' }], ['note', 'Add a note', 'textarea', { wide: true }],
            ],
            values: t,
            after: `<h3 class="form-label">Activity</h3><ol class="crm-log">${t.log.map((l) => `<li>${esc(l.text)}<small>${esc(l.by)} · ${fmtDateTime(l.at)}</small></li>`).join('')}</ol>`,
            onSave: async (f) => { const saved = await D.updateWork(t.id, f); UI.toast(`${saved.number} updated · ${label(saved.status)}`, 'success'); },
        });
    }

    // ── Warranty and AMC ──────────────────────────────────
    const contractMatches = (c, f) => f === 'all' || (f === 'battery' ? c.battery_due : ['amc', 'warranty'].includes(f) ? c.kind === f : c.state === f);

    function contractsPage() {
        const all = D.db().contracts;
        const renewal = (c) => `quotations/new?${new URLSearchParams({
            customer: c.customer_id, rate: c.amount || 6500,
            desc: `${c.kind === 'amc' ? 'AMC renewal' : 'AMC (post-warranty)'} — ${c.product_desc}${c.serial_no ? ` (S/N ${c.serial_no})` : ''}`,
        })}`;
        return page(header('Lifecycle', 'Warranty & AMC', 'Renewals within 30 days and battery banks past replacement age are flagged automatically.',
            button('contract-new', 'New contract', { ico: 'fa-plus', cls: 'btn-primary btn-sm' })),
            chips('contract', ['all', 'expiring', 'expired', 'battery', 'amc', 'warranty'],
                (f) => `${f === 'all' ? 'All' : f === 'battery' ? 'Battery due' : label(f)} ${all.filter((c) => contractMatches(c, f)).length}`) +
            table(['Customer &amp; equipment', 'Type', 'Period', 'Status', 'Battery age', ''], all.filter((c) => contractMatches(c, filters.contract)).map((c) => `<tr>
                <td><a href="#customers/${esc(c.customer_id)}"><strong>${esc(customerName(c))}</strong></a><small>${esc([c.product_desc, c.serial_no].filter(Boolean).join(' · '))}</small></td>
                <td>${label(c.kind)}${c.kind === 'amc' && c.amount > 0 ? `<small class="crm-mono">${inr(c.amount)}</small>` : ''}</td>
                <td>${fmtDate(c.start_date)} to ${fmtDate(c.end_date)}</td>
                <td>${pill(c.state)}<small>${c.days_left < 0 ? `expired ${-c.days_left}d ago` : `${c.days_left}d left`}</small></td>
                <td class="${c.battery_due ? 'crm-danger' : ''}">${c.battery_age_months === null ? '—' : `${c.battery_age_months} mo${c.battery_due ? ' · replace' : ''}`}</td>
                <td><div class="crm-actions">${c.state !== 'active' ? link(renewal(c), 'Renewal quote', { ico: 'fa-file-signature' }) : ''}
                    ${c.battery_due ? link(`quotations/new?customer=${c.customer_id}`, 'Battery quote', { ico: 'fa-car-battery' }) : ''}
                    ${iconButton('contract-edit', c.id, 'fa-pen', 'Edit contract')}${iconButton('contract-delete', c.id, 'fa-trash', 'Delete contract')}</div></td></tr>`), 'Nothing here'));
    }

    function contractDialog(contract) {
        openDialog({
            title: contract ? 'Edit contract' : 'New warranty / AMC',
            fields: [
                ['customer_id', 'Customer', customerOptions(), { required: true, wide: true }], ['kind', 'Type', opts(['amc', 'warranty'])], ['serial_no', 'Serial no.'],
                ['product_desc', 'Equipment covered', 'text', { required: true, wide: true, placeholder: 'e.g. Online UPS 6 kVA + 16 x 42Ah' }],
                ['start_date', 'Start date', 'date', { required: true }], ['end_date', 'End date', 'date', { required: true }], ['battery_install_date', 'Battery installed on', 'date'],
                ['amount', 'AMC value (₹)', 'number'], ['visits_per_year', 'Visits per year', 'number'], ['notes', 'Notes', 'textarea', { wide: true }],
            ],
            values: contract || { kind: 'amc', amount: 0, visits_per_year: 4 },
            onSave: async (f) => {
                if (f.end_date < f.start_date) throw new Error('The end date is before the start date.');
                await D.save('contracts', contract?.id, f);
                UI.toast(contract ? 'Contract updated' : 'Contract added', 'success');
            },
        });
        const { kind, amount, visits_per_year } = document.getElementById('crmModalForm').elements;
        const sync = () => [amount, visits_per_year].forEach((el) => { el.closest('.form-group').hidden = kind.value !== 'amc'; });
        kind.addEventListener('change', sync);
        sync();
    }

    // ── Team and company ──────────────────────────────────
    function teamPage() {
        const hints = {
            admin: 'Everything, incl. reports, users & settings', sales: 'Customers, leads, products, quotations & invoices; updates and closes service tickets',
            technician: 'Only service jobs assigned to them, up to Resolved', pending: 'No CRM access until approved',
        };
        const users = [...D.db().users].sort((a, b) => (b.role === 'pending') - (a.role === 'pending'));
        const waiting = users.filter((u) => u.role === 'pending').length;
        return page(header('Admin', 'Team & roles', `People appear here after they first sign in.${waiting ? ` ${waiting} waiting for approval.` : ''}`), `
            <div class="crm-cards">${D.ROLES.map((r) => `<div class="card crm-ticket"><span>${pill(r)}</span><p class="text-sm">${esc(hints[r])}</p></div>`).join('')}</div>` +
            table(['Name', 'Email', 'Role'], users.map((u) => `<tr><td><strong>${esc(u.name || '—')}</strong>${u.id === D.me().id ? ' (you)' : ''}</td><td>${esc(u.email)}</td>
                <td>${selectHtml(`data-change="role" data-id="${esc(u.id)}" aria-label="Role"`, opts(D.ROLES), u.role)}</td></tr>`), 'No team members'));
    }

    const COMPANY_FIELDS = [
        ['company_name', 'Business name'], ['tagline', 'Tagline'], ['gstin', 'GSTIN'], ['state', 'State (for CGST/SGST vs IGST)', 'text', { required: true }], ['phone', 'Phone'], ['email', 'Email', 'email'],
        ['address', 'Address', 'textarea', { wide: true }], ['bank_details', 'Bank details (printed on invoices)', 'textarea', { wide: true }],
        ['terms', 'Default terms & conditions', 'textarea', { wide: true }], ['battery_replace_months', 'Battery replacement reminder after (months)', 'number', { min: 1, required: true }],
    ];

    function companyPage() {
        _formHash = location.hash;
        return page(header('Admin', 'Company settings', 'These details appear on every quotation and GST invoice.'),
            `<form class="dash-card crm-stack crm-company" id="crmCompanyForm">${fieldsHtml(COMPANY_FIELDS, D.db().settings)}
                <div><button type="submit" class="btn btn-primary">Save settings</button></div></form>`);
    }

    // ── Actions ───────────────────────────────────────────
    function confirmDelete(message, work) {
        UI.confirm(message, () => attempt(null, async () => { await work(); UI.toast('Deleted', 'success'); paint(); }));
    }

    const ACTIONS = {
        'filter': (id) => { const [name, value] = id.split(':'); filters[name] = value; if (name === 'customer' || name === 'newClientService') _customersPage = 1; paint(); },
        'customers-page': (n) => { _customersPage = Number(n); paint(); view().scrollTop = 0; },
        'retry':  () => render(),
        'print':  () => window.print(),
        'lead-new':  () => leadDialog(null),
        'lead-edit': (id) => leadDialog(D.find('leads', id)),
        'lead-delete':  (id) => confirmDelete('Delete this lead?', () => D.remove('leads', id)),
        'lead-convert': (id, btn) => attempt(btn, async () => { await D.convertLead(id); UI.toast('Customer created', 'success'); paint(); }),
        'lead-quote':   (id, btn) => attempt(btn, async () => { const c = await D.convertLead(id); location.hash = `#quotations/new?customer=${c.id}`; }),
        'customer-new':  () => customerDialog(null),
        'customer-edit': (id) => customerDialog(D.find('customers', id)),
        'customer-delete': (id) => confirmDelete('Delete this customer?', async () => { await D.removeCustomer(id); location.hash = '#customers'; }),
        'contact-new':    () => contactDialog(),
        'contact-edit':   (id) => contactDialog(id),
        'contact-delete': (id) => deleteCustomerEntry('contacts', id, 'Delete this contact person?'),
        'unit-panel':  (id) => { _unitPanel = _unitPanel === id ? '' : id; paint(); },
        'unit-new':    () => unitDialog(),
        'unit-edit':   (id) => unitDialog(id),
        'unit-delete': (id) => deleteCustomerEntry('products', id, 'Delete this UPS from the customer?'),
        'component-new':    () => componentDialog(),
        'component-edit':   (id) => componentDialog(id),
        'component-delete': (id) => deleteCustomerEntry('components', id, 'Delete this UPS component?'),
        'product-new':  () => productDialog(null),
        'product-edit': (id) => productDialog(D.find('products', id)),
        'product-delete': (id) => confirmDelete(`Delete ${D.find('products', id).name}?`, () => D.remove('products', id)),
        'stock-down': (id, btn) => attempt(btn, async () => { await D.adjustStock(id, -1); paint(); }),
        'stock-up':   (id, btn) => attempt(btn, async () => { await D.adjustStock(id, 1); paint(); }),
        'doc-save':    (id, btn) => saveDraft(btn),
        'doc-pay':     (id) => paymentDialog(D.find('documents', id)),
        'doc-convert': (id, btn) => attempt(btn, async () => {
            const inv = await D.convertQuotation(id);
            UI.toast(`Invoice ${inv.number} created`, 'success');
            location.hash = `#documents/${inv.id}/print`;
        }),
        'doc-delete': (id) => {
            const d = D.find('documents', id);
            confirmDelete(`Delete ${d.number}?${d.doc_type === 'invoice' ? ' Stock will be restored.' : ''}`, () => D.removeDocument(id));
        },
        'editor-customer': () => customerDialog(null, (c) => { _draft.customer_id = c.id; _draft.tax_mode = gstModeFor(c.id, _draft.tax_mode); }),
        'line-add':    () => { _draft.items.push(blankItem()); paint(); },
        'line-remove': (i) => { _draft.items.splice(i, 1); paint(); },
        'ticket-new':  () => ticketDialog(null),
        'ticket-edit': (id) => ticketDialog(D.find('tickets', id)),
        'ticket-work': (id) => workDialog(D.find('tickets', id)),
        'ticket-delete': (id) => confirmDelete(`Delete ${D.find('tickets', id).number}?`, () => D.remove('tickets', id)),
        'contract-new':  () => contractDialog(null),
        'contract-edit': (id) => contractDialog(D.find('contracts', id)),
        'contract-delete': (id) => confirmDelete('Delete this contract?', () => D.remove('contracts', id)),
    };

    const CHANGES = {
        'customers-per-page': (_, n) => { _customersPerPage = Number(n); _customersPage = 1; },
        'lead-stage':   async (id, status) => { await D.save('leads', id, { status }); UI.toast(`Moved to ${label(status)}`, 'success'); },
        'quote-status': async (id, status) => { await D.save('documents', id, { status }); UI.toast('Status updated', 'success'); },
        'role':         async (id, role) => { const u = await D.setRole(id, role); UI.toast(`${u.name || u.email} is now ${label(role)}`, 'success'); },
    };

    // ── Rendering ─────────────────────────────────────────
    const routeParts = () => location.hash.replace(/^#/, '').split('?')[0].split('/');
    const noAccess = () => page(header('CRM', 'No access', 'Ask an admin to change your role if you need this page.'), '');

    function pendingPage() {
        return page(header('CRM', 'Waiting for approval', `You are signed in as ${D.me().email}. An admin needs to give you a role before you can use the CRM.`,
            button('retry', 'Check again', { ico: 'fa-rotate-right' })), '');
    }

    function paint() {
        const [route = '', ...args] = routeParts();
        if (!D.db()) return;
        updateNav();
        if (!PAGES[route || 'crm']) return;
        const perm = NAV.find((n) => n.route === (route || 'crm'))?.perm || 'docs:read';
        let html;
        if (D.me().role === 'pending') html = pendingPage();
        else if (can(perm)) html = PAGES[route || 'crm'](...args);
        else if (!route || route === 'crm') { location.replace(`#${NAV.find((n) => can(n.perm)).route}`); return; }
        else html = noAccess();
        view().innerHTML = html;
        updateTotals();
    }

    function updateNav() {
        document.getElementById('sidebarUserRole').textContent = label(D.me().role);
        NAV.forEach((n) => { document.getElementById(`nav-${n.route}`).hidden = !can(n.perm); });
        document.querySelector('#nav-tickets .nav-label').textContent = can('tickets:close') ? 'Service Tickets' : 'My Jobs';
    }

    /** Show what is already loaded, then refresh it from the cloud. */
    async function render() {
        const hash = location.hash;
        if (_formHash === hash) return;      // never wipe a half-filled form
        _formHash = null;
        _draft = null;
        if (D.db()) paint();
        else view().innerHTML = `<div class="crm-page crm-page--loading">${UI.skeleton(6)}</div>`;
        if (_formHash) return;
        try {
            await D.load();
        } catch (e) {
            console.error('CRM:', e);
            if (D.db()) UI.toast(e.message, 'error');
            else view().innerHTML = page(header('CRM', "Can't load the CRM", e.message, button('retry', 'Try again', { ico: 'fa-rotate-right' })), '');
            return;
        }
        const typing = view().contains(document.activeElement) && document.activeElement.matches('input, select, textarea');
        if (location.hash === hash && !_formHash && !typing) paint();
    }

    const commands = () => (D.me() ? NAV.filter((n) => can(n.perm)) : []);

    function init() {
        document.getElementById('crmNav').innerHTML = NAV.map((n) => `
            <button type="button" class="nav-item" data-route="${n.route}" id="nav-${n.route}" hidden>
                ${icon(n.icon)}<span class="nav-label">${esc(n.label)}</span></button>`).join('');

        const root = view();
        root.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-act]');
            if (btn) ACTIONS[btn.dataset.act](btn.dataset.id, btn);
        });
        root.addEventListener('input', (e) => {
            const el = e.target;
            if (el.dataset.doc || el.dataset.line) { onEditorInput(el); return; }
            const name = el.dataset.search;
            if (!name) return;
            search[name] = el.value;
            if (name === 'customers') _customersPage = 1;
            const caret = el.selectionStart;
            paint();
            const box = root.querySelector(`[data-search="${name}"]`);
            box.focus();
            box.setSelectionRange(caret, caret);
        });
        root.addEventListener('change', async (e) => {
            const { change, id } = e.target.dataset;
            if (!change) return;
            await attempt(e.target, () => CHANGES[change](id, e.target.value));
            paint();                         // on failure this puts the saved value back
        });
        root.addEventListener('submit', (e) => {
            e.preventDefault();
            attempt(e.submitter, async () => {
                await D.saveSettings(readFields(e.target, COMPANY_FIELDS));
                UI.toast('Settings saved', 'success');
            });
        });
        ['crmModalClose', 'crmModalCancel'].forEach((id) => document.getElementById(id).addEventListener('click', closeDialog));
    }

    return { init, render, commands };
})();

window.Crm = Crm;
