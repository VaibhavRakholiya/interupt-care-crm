/**
 * Router
 * Hash-based SPA routing. The CRM screens (see crm.js) all render into #view-crm;
 * #settings is the only other view.
 */

const Router = (() => {
    const DEFAULT_VIEW = 'crm';

    const LABELS = {
        settings:  'Settings',
        crm:       'Command Center',
        leads:     'Leads Pipeline',
        customers: 'Customers',
        products:  'Products & Stock',
        quotations: 'Quotations',
        invoices:  'GST Invoices',
        documents: 'Document',
        tickets:   'Service Tickets',
        contracts: 'Warranty & AMC',
        team:      'Team & Roles',
        company:   'Company Settings',
    };

    const currentRoute = () => window.location.hash.replace(/^#/, '').split(/[?/]/)[0] || DEFAULT_VIEW;

    function navigate(view) {
        window.location.hash = `#${LABELS[view] ? view : DEFAULT_VIEW}`;
    }

    function activate() {
        const view = currentRoute();
        if (!LABELS[view]) {
            window.location.replace(`#${DEFAULT_VIEW}`);
            return;
        }

        // Swap active view
        const isSettings = view === 'settings';
        document.getElementById('view-settings').classList.toggle('active', isSettings);
        document.getElementById('view-crm').classList.toggle('active', !isSettings);

        // Highlight sidebar nav
        document.querySelectorAll('.nav-item[data-route]').forEach(el => {
            const on = el.dataset.route === view;
            el.classList.toggle('active', on);
            if (on) el.setAttribute('aria-current', 'page');
            else    el.removeAttribute('aria-current');
        });

        document.getElementById('headerBreadcrumb').innerHTML = `<strong>${UI.escHtml(LABELS[view])}</strong>`;

        if (isSettings) renderSettings();
        Crm.render();       // on Settings too: loading the user's role is what fills the sidebar
    }

    function renderSettings() {
        const username = localStorage.getItem('username') || 'User';
        const theme    = document.documentElement.getAttribute('data-theme') || 'dark';

        document.getElementById('settingsAvatar').textContent = username[0].toUpperCase();
        document.getElementById('settingsUsername').textContent = username;

        // Highlight active theme
        document.querySelectorAll('[data-theme-pick]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.themePick === theme);
        });
    }

    function init() {
        // Navigation click handlers
        document.querySelectorAll('.nav-item[data-route]').forEach(el => {
            el.addEventListener('click', () => navigate(el.dataset.route));
        });

        window.addEventListener('hashchange', activate);
        activate();
    }

    return { init, navigate };
})();

window.Router = Router;
