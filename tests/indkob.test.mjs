import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open } from './app.mjs';

const run = (name, opts, fn) => test(name, async () => {
  const a = await open(opts);
  try { await fn(a); assert.deepEqual(a.errors, []); } finally { await a.close(); }
});

run('en ændring, mens den forrige sendes, bliver også gemt', {}, async (a) => {
  a.api.wlat = 400;
  await a.update('Salsa', { qty: '2' });
  await a.page.waitForTimeout(150);
  await a.update('Salsa', { qty: '3' });
  await a.idle();
  assert.equal(a.db('Salsa').qty, '3');
});

run('slet og fortryd, mens nettet er væk, ender med at varen findes', {}, async (a) => {
  a.api.fail = { status: 503, message: 'Service Unavailable' };
  await a.update('Salsa', { qty: '2' });
  await a.page.evaluate(() => { const it = state.items.find((i) => i.name === 'Salsa'); deleteItem(it.id); restoreItems([it]); });
  await a.page.waitForTimeout(300);
  a.api.fail = null;
  await a.page.evaluate(() => flush());
  await a.idle();
  assert.equal(a.db('Salsa')?.qty, '2');
});

for (const fail of [{ status: 503, message: 'Service Unavailable' }, { status: 401, message: 'JWT expired' }]) {
  run(`serverfejl ${fail.status}: ændringen bliver i køen og sendes senere`, {}, async (a) => {
    a.api.fail = fail;
    await a.update('Salsa', { note: 'stærk' });
    await a.page.waitForTimeout(400);
    assert.equal(await a.page.evaluate(() => queue.length), 1);
    assert.equal(a.db('Salsa').note, '');
    a.api.fail = null;
    await a.page.evaluate(() => flush());
    await a.idle();
    assert.equal(a.db('Salsa').note, 'stærk');
  });
}

run('ugyldige data spærrer ikke køen, og telefonen viser det, der er gemt', {}, async (a) => {
  a.api.fail = { status: 400, message: 'invalid input' };
  await a.update('Salsa', { note: 'x' });
  await a.idle();
  await a.page.waitForFunction(() => state.items.find((i) => i.name === 'Salsa').note === '', null, { timeout: 5000 });
});

run('flueben sat under en hentning bliver stående', {}, async (a) => {
  a.api.lat = 700;
  await a.page.evaluate(() => { refreshFromServer(); });
  await a.page.waitForTimeout(150);
  await a.name('Mælk').tap();
  await a.page.waitForTimeout(1200);
  assert.equal((await a.local('Mælk')).checked, true);
  assert.equal(a.db('Mælk').checked, true);
});

run('udløbet login og net, der hænger: listen vises, og intet går tabt', {}, async (a) => {
  await a.expireLogin();
  a.api.auth = 'hang';
  await a.page.reload();
  await a.page.waitForSelector('.item', { timeout: 2000 });
  assert.equal(await a.page.locator('#auth').isVisible(), false);
  await a.name('Mælk').tap();
  await a.page.waitForTimeout(600);
  assert.equal((await a.local('Mælk')).checked, true);
  assert.equal(a.db('Mælk').checked, false);
  a.api.auth = 'ok';
  await a.page.reload();
  await a.idle();
  assert.equal(a.db('Mælk').checked, true);
  assert.equal(a.api.db.shopping_lists.length, 1);
});

run('afkrydsning kan fortrydes, også butikshukommelsen', {}, async (a) => {
  await a.name('Salsa').tap();
  await a.page.waitForSelector('#toast.show');
  assert.equal(await a.page.textContent('#toastText'), 'Salsa i kurven');
  await a.page.tap('#toastAction');
  await a.idle();
  assert.equal(a.db('Salsa').checked, false);
  assert.deepEqual(a.api.db.shopping_catalog.find((c) => c.name === 'Salsa').store_counts, {});
});

run('dobbelttryk krydser kun den ene vare af', {}, async (a) => {
  for (const gap of [120, 330]) {
    await a.page.waitForTimeout(600);
    const row = a.name(gap === 120 ? 'Salsa' : 'Mælk');
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const box = await row.boundingBox();
    const before = await a.page.evaluate(() => state.items.filter((i) => i.checked).length);
    await a.page.touchscreen.tap(box.x + 8, box.y + 8);
    await a.page.waitForTimeout(gap);
    await a.page.touchscreen.tap(box.x + 8, box.y + 8);
    await a.page.waitForTimeout(500);
    assert.equal(await a.page.evaluate(() => state.items.filter((i) => i.checked).length), before + 1);
  }
});

run('Handl: kun varer på skærmen, og et tryk på tilbudsmærket krydser af', {}, async (a) => {
  assert.equal(await a.page.locator('.deal-banner').isVisible(), true);
  await a.page.tap('#shopBtn');
  assert.equal(await a.page.locator('.deal-banner').isVisible(), false);
  assert.equal(await a.page.locator('.group-seg').isVisible(), false);
  await a.page.locator('.item:has-text("Kaffe") .offer-tag').tap();
  await a.page.waitForTimeout(500);
  assert.equal((await a.local('Kaffe')).checked, true);
  assert.equal(await a.page.locator('#sheet.show').count(), 0);
});

run('kategorifilteret viser også tilbud uden kategori fra prej', {}, async (a) => {
  await a.page.evaluate(() => { ls.set('indkob-tilbud-filter', { chains: [], cats: ['koed-og-fisk'] }); openOffers(''); });
  assert.match(await a.page.textContent('.ocount'), /^3 tilbud/);
});

run('tilbudsmærker følger med, når tilbuddene hentes igen', {}, async (a) => {
  assert.equal(await a.page.locator('.item:has-text("Kaffe") .offer-tag').count(), 1);
  a.api.db.tilbud_current = a.api.db.tilbud_current.filter((o) => !/Kaffe/.test(o.name));
  await a.page.evaluate(() => loadOffers(true));
  await a.page.waitForFunction(() => ![...document.querySelectorAll('.item')].some((x) => /Kaffe/.test(x.textContent) && x.querySelector('.offer-tag')));
});

run('tekststørrelse og tema virker fra menuen', {}, async (a) => {
  await a.page.tap('#menuBtn');
  await a.page.waitForTimeout(400);
  await a.page.locator('#baseSettings button:text-is("Stor")').tap();
  await a.page.locator('#baseSettings button:text-is("Mørkt")').tap();
  const r = await a.page.evaluate(() => [getComputedStyle(document.documentElement).fontSize, document.documentElement.dataset.theme]);
  assert.deepEqual(r, ['17.92px', 'dark']);
});

run('appen åbner fra gemt kopi, når serveren er langsom, og tilbyder ny udgave', { sw: true }, async (a) => {
  await a.page.evaluate(() => navigator.serviceWorker.ready);
  await a.page.waitForFunction(() => navigator.serviceWorker.controller);
  a.site.delay = 3000;
  let t = Date.now();
  await a.page.reload({ waitUntil: 'commit' });
  await a.page.waitForSelector('.item');
  assert.ok(Date.now() - t < 2000, `tog ${Date.now() - t} ms`);
  await a.page.waitForTimeout(3300); // lad hentningen i baggrunden blive færdig
  a.site.delay = 0; a.site.extra = '<!-- ny -->';
  await a.page.reload();
  await a.page.waitForFunction(() => $('toastText').textContent.startsWith('Ny udgave'), null, { timeout: 5000 });
  await a.page.reload();
  assert.match(await a.page.content(), /<!-- ny -->/);
});
