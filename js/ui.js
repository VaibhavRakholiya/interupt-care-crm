/**
 * UI Module
 * Toast notifications, confirm dialog, command palette (Cmd+K), sidebar toggle
 * (Cmd/Ctrl+B), theme toggle, logout, settings wiring.
 */

const UI = (() => {
    let _confirmCb      = null;
    let _cmdSelectedIdx = 0;
    let _cmdActions     = [];

    // ══════════════════════════════════════════════════════
    // FOCUS MANAGEMENT
    // ══════════════════════════════════════════════════════
    const FOCUSABLE = [
        'a[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
        'select:not([disabled])', 'textarea:not([disabled])',
        '[tabindex]:not([tabindex="-1"])', '[contenteditable="true"]'
    ].join(',');

    function focusableWithin(container) {
        return Array.from(container.querySelectorAll(FOCUSABLE))
            .filter(el => el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    }

    /**
     * Confine Tab focus to `container` until the returned release() is called.
     * Restores focus to whatever was focused beforehand.
     */
    function trapFocus(container, onEscape) {
        if (!container) return () => {};
        const previous = document.activeElement;

        const first = focusableWithin(container)[0];
        // Prefer a text input if the dialog leads with one.
        const preferred = container.querySelector('input:not([type="hidden"]), textarea') || first;
        preferred?.focus();

        function onKeydown(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onEscape?.();
                return;
            }
            if (e.key !== 'Tab') return;

            const items = focusableWithin(container);
            if (!items.length) { e.preventDefault(); return; }
            const firstEl = items[0];
            const lastEl  = items[items.length - 1];

            if (e.shiftKey && document.activeElement === firstEl) {
                e.preventDefault(); lastEl.focus();
            } else if (!e.shiftKey && document.activeElement === lastEl) {
                e.preventDefault(); firstEl.focus();
            } else if (!container.contains(document.activeElement)) {
                e.preventDefault(); firstEl.focus();
            }
        }

        container.addEventListener('keydown', onKeydown, true);

        return function release() {
            container.removeEventListener('keydown', onKeydown, true);
            if (previous && document.contains(previous)) previous.focus();
        };
    }

    // Active traps, keyed by the element they guard, so open/close stays symmetric.
    const _traps = new Map();

    function beginTrap(key, container, onEscape) {
        endTrap(key);
        if (container) _traps.set(key, trapFocus(container, onEscape));
    }

    function endTrap(key) {
        const release = _traps.get(key);
        if (release) { release(); _traps.delete(key); }
    }

    // ══════════════════════════════════════════════════════
    // TOAST NOTIFICATIONS
    // ══════════════════════════════════════════════════════
    function toast(message, type = 'info', title) {
        const container = document.getElementById('toast-container');
        if (!container) return;

        const icons = {
            success: 'fa-circle-check',
            error:   'fa-circle-xmark',
            warning: 'fa-triangle-exclamation',
            info:    'fa-circle-info',
        };

        const el = document.createElement('div');
        el.className = `toast toast-${type}`;
        el.innerHTML = `
            <div class="toast-icon"><i class="fa-solid ${icons[type] || icons.info}"></i></div>
            <div class="toast-content">
                ${title ? `<div class="toast-title">${escHtml(title)}</div>` : ''}
                <div class="toast-message">${escHtml(message)}</div>
            </div>
            <div class="toast-close"><i class="fa-solid fa-xmark"></i></div>
        `;

        container.appendChild(el);
        el.querySelector('.toast-close').addEventListener('click', () => dismissToast(el));
        setTimeout(() => dismissToast(el), 4000);
    }

    function dismissToast(el) {
        if (!el.parentNode) return;
        el.classList.add('removing');
        setTimeout(() => el.parentNode && el.parentNode.removeChild(el), 260);
    }

    // ══════════════════════════════════════════════════════
    // CONFIRM DIALOG
    // ══════════════════════════════════════════════════════
    /**
     * Confirm dialog. Callback form is kept for existing callers; it also
     * returns a Promise<boolean> so new code can `await UI.confirm(...)`.
     */
    function confirm(message, callback, okLabel = 'Delete', okClass = 'btn-danger', opts = {}) {
        const scrim = document.getElementById('confirmModalScrim');
        document.getElementById('confirmMessage').textContent = message;
        document.getElementById('confirmTitle').textContent = opts.title || 'Confirm';

        const okBtn = document.getElementById('confirmOk');
        if (okBtn) {
            okBtn.textContent = okLabel;
            okBtn.className   = `btn ${okClass}`;
        }
        scrim.classList.add('open');

        return new Promise(resolve => {
            _confirmCb = (ok) => {
                if (ok && callback) callback();
                resolve(ok);
            };
            // Focus the cancel button by default — destructive dialogs should
            // never confirm on a stray Enter. (The trap itself is installed by
            // the scrim observer in installDialogObserver.)
            setTimeout(() => document.getElementById('confirmCancel')?.focus(), 0);
        });
    }

    function closeConfirm(ok = false) {
        const cb = _confirmCb;
        _confirmCb = null;
        document.getElementById('confirmModalScrim').classList.remove('open');
        if (cb) cb(ok);
    }

    // ══════════════════════════════════════════════════════
    // DIALOG OBSERVER
    // ══════════════════════════════════════════════════════
    /**
     * Every dialog in the app is a scrim that gets an `open` class. Rather than
     * ask each module to manage focus, watch the class and install/release the
     * trap centrally — so any future dialog is accessible for free.
     */
    function installDialogObserver() {
        const scrims = document.querySelectorAll('.modal-scrim, #command-palette-scrim');

        scrims.forEach(scrim => {
            const key = scrim.id || `scrim-${Math.random()}`;

            new MutationObserver(() => {
                const isOpen = scrim.classList.contains('open');
                const dialog = scrim.querySelector('.modal, .command-palette');
                if (isOpen) {
                    beginTrap(key, dialog, () => {
                        // Defer to the dialog's own close button so each module
                        // keeps ownership of its teardown.
                        const closeBtn = scrim.querySelector('.modal-close');
                        if (closeBtn) closeBtn.click();
                        else scrim.classList.remove('open');
                    });
                } else {
                    endTrap(key);
                }
            }).observe(scrim, { attributes: true, attributeFilter: ['class'] });
        });
    }

    // ══════════════════════════════════════════════════════
    // COMMAND PALETTE
    // ══════════════════════════════════════════════════════
    function openCommandPalette() {
        const scrim = document.getElementById('command-palette-scrim');
        if (!scrim) return;
        scrim.classList.add('open');
        const input = document.getElementById('cmdPaletteInput');
        if (input) {
            input.value = '';
            input.focus();
            renderCmdResults('');
        }
    }

    function closeCommandPalette() {
        document.getElementById('command-palette-scrim')?.classList.remove('open');
        _cmdSelectedIdx = 0;
        _cmdActions = [];
    }

    function updateCmdSelection(scroll = true) {
        const container = document.getElementById('cmdPaletteResults');
        if (!container) return;
        container.querySelectorAll('.command-item').forEach(el => {
            el.classList.toggle('selected', parseInt(el.dataset.cmdItemIdx, 10) === _cmdSelectedIdx);
        });
        if (scroll) {
            container.querySelector('.command-item.selected')?.scrollIntoView({ block: 'nearest' });
        }
    }

    function activateCmdSelection() {
        _cmdActions[_cmdSelectedIdx]?.();
    }

    function renderCmdResults(query) {
        const container = document.getElementById('cmdPaletteResults');
        if (!container) return;

        const q = query.toLowerCase().trim();
        const cmds = [
            ...Crm.commands(),
            { icon: 'fa-gear', label: 'Settings', route: 'settings' },
        ].filter(c => c.label.toLowerCase().includes(q));

        _cmdActions = cmds.map(c => () => { closeCommandPalette(); Router.navigate(c.route); });
        _cmdSelectedIdx = 0;
        container.innerHTML = cmds.length
            ? `<div class="command-group-title">Go to</div>` + cmds.map((c, idx) => `
                <div class="command-item" data-cmd-item-idx="${idx}">
                    <i class="fa-solid ${c.icon}"></i>
                    <span class="command-item-label">${escHtml(c.label)}</span>
                </div>`).join('')
            : `<div class="command-palette-empty">No results for "${escHtml(query)}"</div>`;

        container.querySelectorAll('[data-cmd-item-idx]').forEach(el => {
            const idx = parseInt(el.dataset.cmdItemIdx, 10);
            el.addEventListener('click', () => _cmdActions[idx]?.());
            el.addEventListener('mouseenter', () => {
                _cmdSelectedIdx = idx;
                updateCmdSelection(false);
            });
        });

        updateCmdSelection(false);
    }

    // ══════════════════════════════════════════════════════
    // THEME TOGGLE
    // ══════════════════════════════════════════════════════
    function applyTheme(theme) {
        document.documentElement.setAttribute('data-theme', theme);
        localStorage.setItem('interrupt-care-theme', theme);
        const icon = document.getElementById('headerThemeIcon');
        if (icon) icon.className = `fa-solid ${theme === 'dark' ? 'fa-sun' : 'fa-moon'}`;

        // Sync settings chips
        document.querySelectorAll('[data-theme-pick]').forEach(btn => {
            const on = btn.dataset.themePick === theme;
            btn.classList.toggle('active', on);
            btn.setAttribute('aria-pressed', String(on));
        });

        document.querySelector('meta[name="theme-color"]')
            ?.setAttribute('content', theme === 'dark' ? '#0f172a' : '#ffffff');
    }

    function toggleTheme() {
        const current = document.documentElement.getAttribute('data-theme') || 'dark';
        applyTheme(current === 'dark' ? 'light' : 'dark');
    }

    function isTypingShortcutTarget(el) {
        if (!el || !el.tagName) return false;
        const tag = el.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
        return !!el.isContentEditable;
    }

    /** Toggle left nav: mobile drawer vs desktop collapsed rail (same as header button). */
    function toggleAppSidebar() {
        const sidebar = document.getElementById('sidebar');
        if (!sidebar) return;
        let expanded;
        if (window.innerWidth <= 680) {
            expanded = sidebar.classList.toggle('mobile-open');
            document.getElementById('mobileSidebarOverlay')?.classList.toggle('visible');
        } else {
            expanded = !sidebar.classList.toggle('collapsed');
        }
        document.getElementById('sidebarToggle')?.setAttribute('aria-expanded', String(expanded));
    }

    // ══════════════════════════════════════════════════════
    // KEYBOARD SHORTCUTS
    // ══════════════════════════════════════════════════════
    const SHORTCUTS = [
        { group: 'General', keys: ['⌘', 'K'], desc: 'Search / command palette' },
        { group: 'General', keys: ['⌘', 'B'], desc: 'Toggle sidebar' },
        { group: 'General', keys: ['R'],      desc: 'Refresh from cloud' },
        { group: 'General', keys: ['?'],      desc: 'This help sheet' },
        { group: 'General', keys: ['Esc'],    desc: 'Close dialog' },
    ];

    function anyOverlayOpen() {
        return !!document.querySelector('.modal-scrim.open, #command-palette-scrim.open, #shortcutsScrim.open');
    }

    function installShortcuts() {
        document.addEventListener('keydown', (e) => {
            // ── Modifier shortcuts work even while typing ──
            const mod = e.metaKey || e.ctrlKey;

            if (mod && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                openCommandPalette();
                return;
            }

            // ── Everything below is inert while typing ──
            if (isTypingShortcutTarget(e.target)) return;

            if (mod && e.key.toLowerCase() === 'b') {
                e.preventDefault();
                toggleAppSidebar();
                return;
            }

            if (mod) return;            // leave other browser shortcuts alone
            if (anyOverlayOpen()) return;

            if (e.key === '?') {
                e.preventDefault();
                openShortcutsSheet();
            } else if (e.key.toLowerCase() === 'r') {
                e.preventDefault();
                document.getElementById('headerRefreshCloudBtn')?.click();
            }
        });
    }

    // ── Shortcuts help sheet (built on demand) ─────────────
    function openShortcutsSheet() {
        let scrim = document.getElementById('shortcutsScrim');
        if (!scrim) {
            scrim = document.createElement('div');
            scrim.className = 'modal-scrim';
            scrim.id = 'shortcutsScrim';

            const groups = [...new Set(SHORTCUTS.map(s => s.group))];
            scrim.innerHTML = `
                <div class="modal shortcuts-modal" role="dialog" aria-modal="true" aria-labelledby="shortcutsTitle">
                    <div class="modal-header">
                        <h2 class="modal-title" id="shortcutsTitle">Keyboard shortcuts</h2>
                        <button class="modal-close" id="shortcutsClose" aria-label="Close dialog">
                            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                        </button>
                    </div>
                    <div class="modal-body">
                        ${groups.map(g => `
                            <div class="shortcuts-group">
                                <h3 class="shortcuts-group-title">${escHtml(g)}</h3>
                                ${SHORTCUTS.filter(s => s.group === g).map(s => `
                                    <div class="shortcuts-row">
                                        <span class="shortcuts-desc">${escHtml(s.desc)}</span>
                                        <span class="shortcuts-keys">
                                            ${s.keys.map(k => `<kbd>${escHtml(k)}</kbd>`).join('')}
                                        </span>
                                    </div>`).join('')}
                            </div>`).join('')}
                    </div>
                </div>`;
            document.body.appendChild(scrim);

            scrim.querySelector('#shortcutsClose').addEventListener('click', closeShortcutsSheet);
            scrim.addEventListener('click', e => { if (e.target === scrim) closeShortcutsSheet(); });
        }
        scrim.classList.add('open');
        beginTrap('shortcuts', scrim.querySelector('.modal'), closeShortcutsSheet);
    }

    function closeShortcutsSheet() {
        endTrap('shortcuts');
        document.getElementById('shortcutsScrim')?.classList.remove('open');
    }

    // ══════════════════════════════════════════════════════
    // INIT
    // ══════════════════════════════════════════════════════
    function init() {
        installShortcuts();
        installDialogObserver();

        // ── Command Palette ────────────────────────────────
        document.getElementById('cmdPaletteTrigger')?.addEventListener('click', openCommandPalette);
        document.getElementById('command-palette-scrim')?.addEventListener('click', (e) => {
            if (e.target === document.getElementById('command-palette-scrim')) closeCommandPalette();
        });
        document.getElementById('cmdPaletteInput')?.addEventListener('input', (e) => {
            renderCmdResults(e.target.value);
        });
        document.getElementById('cmdPaletteInput')?.addEventListener('keydown', (e) => {
            if (!_cmdActions.length) return;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                _cmdSelectedIdx = (_cmdSelectedIdx + 1) % _cmdActions.length;
                updateCmdSelection();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                _cmdSelectedIdx = (_cmdSelectedIdx - 1 + _cmdActions.length) % _cmdActions.length;
                updateCmdSelection();
            } else if (e.key === 'Enter') {
                e.preventDefault();
                activateCmdSelection();
            }
        });

        // ── Confirm dialog ─────────────────────────────────
        document.getElementById('confirmOk')?.addEventListener('click', () => closeConfirm(true));
        document.getElementById('confirmCancel')?.addEventListener('click', () => closeConfirm(false));
        document.getElementById('confirmModalClose')?.addEventListener('click', () => closeConfirm(false));
        document.getElementById('confirmModalScrim')?.addEventListener('click', e => {
            if (e.target === document.getElementById('confirmModalScrim')) closeConfirm(false);
        });

        // ── Theme toggle ───────────────────────────────────
        document.getElementById('themeToggleBtn')?.addEventListener('click', toggleTheme);

        // Initial theme icon
        const theme = document.documentElement.getAttribute('data-theme') || 'dark';
        const icon  = document.getElementById('headerThemeIcon');
        if (icon) icon.className = `fa-solid ${theme === 'dark' ? 'fa-sun' : 'fa-moon'}`;

        // Settings theme pickers
        document.querySelectorAll('[data-theme-pick]').forEach(btn => {
            btn.addEventListener('click', () => applyTheme(btn.dataset.themePick));
        });

        // ── Logout ─────────────────────────────────────────
        function doLogout() {
            // Best-effort — the app must still land back on the login page
            // even if this fails (offline, SDK not loaded), so it's not
            // awaited (TASK-584).
            if (window.firebase?.auth) firebase.auth().signOut().catch(() => {});
            localStorage.removeItem('isLoggedIn');
            localStorage.removeItem('loginTime');
            window.location.href = 'login.html';
        }
        document.getElementById('logoutBtn')?.addEventListener('click', doLogout);
        document.getElementById('settingsLogoutBtn')?.addEventListener('click', doLogout);

        // Sidebar user menu
        document.getElementById('sidebarUser')?.addEventListener('click', (e) => {
            if (e.target.closest('#logoutBtn')) return;
            Router.navigate('settings');
        });

        document.getElementById('headerRefreshCloudBtn')?.addEventListener('click', () => Crm.render());

        // ── Sidebar toggle ─────────────────────────────────
        const sidebar = document.getElementById('sidebar');
        document.getElementById('sidebarToggle')?.addEventListener('click', toggleAppSidebar);

        document.getElementById('mobileSidebarOverlay')?.addEventListener('click', () => {
            sidebar.classList.remove('mobile-open');
            document.getElementById('mobileSidebarOverlay')?.classList.remove('visible');
        });

        // ── User display ───────────────────────────────────
        const username  = localStorage.getItem('username') || 'User';
        const initial   = username[0].toUpperCase();
        const avatarEl  = document.getElementById('sidebarUserAvatar');
        const nameEl    = document.getElementById('sidebarUserName');
        if (avatarEl) avatarEl.textContent = initial;
        if (nameEl)   nameEl.textContent   = username;
    }

    // ── Helpers ────────────────────────────────────────────
    function escHtml(str) {
        return String(str ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    function emptyState({ icon = 'fa-inbox', title, body = '' }) {
        return `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa-solid ${escHtml(icon)}" aria-hidden="true"></i></div>
                <p class="empty-state-title">${escHtml(title)}</p>
                ${body ? `<p class="empty-state-desc">${escHtml(body)}</p>` : ''}
            </div>`;
    }

    /** Loading placeholder. */
    function skeleton(count = 5) {
        return `<div class="skeleton-wrap" aria-hidden="true">${'<div class="skeleton skeleton-row"></div>'.repeat(count)}</div>`;
    }

    return { init, toast, confirm, escHtml, emptyState, skeleton };
})();

window.UI = UI;

// ── App bootstrap ──────────────────────────────────────────
const App = (() => {
    function init() {
        UI.init();
        Crm.init();
        Router.init();
    }

    return { init };
})();

window.App = App;
