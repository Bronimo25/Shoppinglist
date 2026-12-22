// Åbner den rigtige index.html i Chromium mod en falsk Supabase i hukommelsen, så gemmekøen kan testes
// med langsomt net, serverfejl og udløbet login. Kun opdigtede data; rører aldrig den rigtige database.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const SESSION = 'sb-vydqkefzithnugprzreo-auth-token';
export const LIST = '11111111-1111-4111-8111-111111111111';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function seed() {
  const item = (name, x = {}) => ({ id: id(), list_id: LIST, name, qty: '', category: 'Kolonial', store: null, note: '', price: null, urgent: false, checked: false, checked_at: null, added_by: 'Test', created_at: new Date().toISOString(), ...x });
  const offer = (chain_slug, name, category = null) => ({ id: id(), chain_slug, name, brand: null, price: 2000, normal_price: 3000, discount_pct: null, multi_buy: null, quantity_label: '400 g', unit_price_label: null, image_url: null, category, offer_ends: '2099-12-31' });
  const items = [item('Salsa', { store: 'Rema 1000' }), item('Agurk', { store: 'Rema 1000', category: 'Frugt & grønt' }), item('Kaffe', { store: 'Netto', category: 'Drikkevarer' }), item('Mælk', { category: 'Mejeri & æg' }), item('Rejer', { category: 'Kød & fisk' })];
  return {
    shopping_lists: [{ id: LIST, name: 'Indkøb', icon: '🛒', position: 0 }],
    shopping_items: items,
    shopping_catalog: items.map((i) => ({ name_key: i.name.toLowerCase(), name: i.name, category: i.category, last_qty: '', last_price: null, use_count: 1, favorite: false, last_used: i.created_at, store_counts: {}, last_store: null, default_qty: '' })),
    shopping_templates: [], shopping_prices: [], tilbud_watch: [],
    shopping_categories: ['Frugt & grønt', 'Kød & fisk', 'Mejeri & æg', 'Kolonial', 'Drikkevarer', 'Andet'].map((name, position) => ({ id: id(), name, emoji: '📦', position, builtin_key: name })),
    shopping_stores: [['Rema 1000', 'rema1000.dk'], ['Netto', 'netto.dk']].map(([name, domain], position) => ({ id: id(), name, emoji: '🏪', domain, position })),
    tilbud_current: [offer('rema1000', 'Kaffe Gevalia'), offer('superbrugsen', 'Hakket Oksekød 8-12%'), offer('rema1000', 'Rødspættefileter'), offer('bilkatogo', 'Kyllingebryst', 'koed-og-fisk'), offer('bilkatogo', 'Letmælk', 'mejeri-og-koel')],
  };
}
const token = (exp) => {
  const jwt = [{ alg: 'HS256' }, { sub: 'u', exp, role: 'authenticated' }, 'x'].map((x) => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');
  return JSON.stringify({ access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: 'u', email: 'test@example.com' } });
};

// api.lat / api.wlat: forsinkelse på læs/skriv. api.fail: { status, message } på alle skrivninger. api.auth: 'ok' | 'hang'
export async function open({ sw = false, viewport = { width: 390, height: 844 } } = {}) {
  const site = { delay: 0, extra: '' };
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    await sleep(site.delay);
    try {
      const file = path === '/' ? '/index.html' : path;
      let body = await readFile(ROOT + file);
      if (file === '/index.html' && site.extra) body = body.toString().replace('</body>', `${site.extra}</body>`);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'text/plain' }); res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}/`;
  const api = { db: seed(), lat: 0, wlat: 0, fail: null, auth: 'ok' };
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport, hasTouch: true, serviceWorkers: sw ? 'allow' : 'block' });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await ctx.routeWebSocket(/supabase\.co/, () => {});
  await ctx.route(/supabase\.co/, async (route) => {
    const req = route.request(), u = new URL(req.url()), table = u.pathname.split('/').pop(), method = req.method();
    const reply = (status, body) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) }).catch(() => {});
    if (method === 'OPTIONS') return reply(204);
    if (u.pathname.startsWith('/auth/')) return api.auth === 'hang' ? undefined : reply(200, JSON.parse(token(4e9)));
    if (table === 'my_display_name') return reply(200, 'Test');
    if (method === 'GET') {
      const rows = structuredClone(api.db[table] || []); // øjebliksbillede, før forsinkelsen
      await sleep(api.lat);
      return reply(200, rows);
    }
    const body = req.postDataJSON();
    await sleep(api.wlat);
    if (api.fail) return reply(api.fail.status, { message: api.fail.message });
    const pk = table === 'shopping_catalog' ? 'name_key' : 'id', rows = (api.db[table] ||= []);
    if (method === 'DELETE') { const v = u.searchParams.get(pk).slice(3); api.db[table] = rows.filter((r) => r[pk] !== v); return reply(204); }
    for (const row of [].concat(body)) { const old = rows.find((r) => r[pk] === row[pk]); if (old) Object.assign(old, row); else rows.push(row); }
    return reply(201);
  });
  await ctx.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [SESSION, token(4e9)]);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => state.items.length > 0 && offers.length > 0);
  await page.waitForTimeout(150);
  const db = (name) => api.db.shopping_items.find((i) => i.name === name);
  const local = (name) => page.evaluate((x) => state.items.find((i) => i.name === x), name);
  const update = (name, patch) => page.evaluate(([x, p]) => updateItem(state.items.find((i) => i.name === x).id, p), [name, patch]);
  const idle = () => page.waitForFunction(() => !queue.length && !flushP, null, { timeout: 15000 });
  const name = (x) => page.locator(`.item:has(.name:text-is("${x}")) .name`).first();
  const expireLogin = () => page.evaluate(([k, v]) => localStorage.setItem(k, v), [SESSION, token(1000)]);
  const close = async () => { await browser.close(); server.closeAllConnections(); server.close(); };
  return { page, ctx, api, site, url, errors, db, local, update, idle, name, expireLogin, close };
}
