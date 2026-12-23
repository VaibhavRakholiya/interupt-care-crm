/** In-memory stand-in for the parts of the Realtime Database REST API the CRM uses. */
globalThis.createFakeRtdb = (root = {}) => {
    const split = (p) => p.split('/').filter(Boolean);
    const get = (p) => split(p).reduce((n, k) => n?.[k], root) ?? null;
    const clean = (v) => {
        if (v === null || typeof v !== 'object') return v;
        const kept = Object.entries(v).map(([k, x]) => [k, clean(x)]).filter(([, x]) => x !== null && x !== undefined);
        if (!kept.length) return null;
        return Array.isArray(v) ? kept.map(([, x]) => x) : Object.fromEntries(kept);
    };
    const set = (p, v) => {
        const keys = split(p), last = keys.pop();
        const parent = keys.reduce((n, k) => (n[k] ??= {}), root);
        const next = v?.['.sv'] ? (parent[last] || 0) + v['.sv'].increment : clean(v);
        if (next === null) delete parent[last]; else parent[last] = next;
    };
    const etag = (p) => JSON.stringify(get(p));
    const fetch = async (url, { method = 'GET', headers = {}, body } = {}) => {
        const { pathname, searchParams } = new URL(url);
        const path = pathname.replace(/\.json$/, '');
        const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { etag: encodeURIComponent(etag(path)) } });
        if (headers['if-match'] && headers['if-match'] !== encodeURIComponent(etag(path))) return reply(412, null);
        if (method === 'PUT') set(path, JSON.parse(body));
        if (method === 'PATCH') Object.entries(JSON.parse(body)).forEach(([k, v]) => set(`${path}/${k}`, v));
        if (searchParams.has('orderBy')) {
            const key = JSON.parse(searchParams.get('orderBy')), value = JSON.parse(searchParams.get('equalTo'));
            return reply(200, Object.fromEntries(Object.entries(get(path) || {}).filter(([, r]) => r[key] === value)));
        }
        return reply(200, get(path));
    };
    return { fetch, get };
};
