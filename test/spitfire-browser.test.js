// Audit B2: the Spitfire page never applies an answer to a draft that changed after the request.
// Real browser (Playwright, headless Chromium) against the real server; API responses are held back
// with page.route so edits, clears and reordering happen while a request is in flight.
// Runs when HUM_PLAYWRIGHT points at an installed playwright package, e.g.
//   HUM_PLAYWRIGHT=/root/legendarypicks/node_modules/playwright/index.js npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const PW = process.env.HUM_PLAYWRIGHT;
const skip = !PW && 'set HUM_PLAYWRIGHT to a playwright package to run browser tests';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-browser-'));
process.env.DATA_DIR = dir;
process.env.AUDIO_PROVIDER = 'demo';
process.env.SPITFIRE_CORPUS = 'builtin';

let browser; let server; let url;
before(async () => {
    if (skip) return;
    const { chromium } = createRequire(import.meta.url)(PW);
    const { createApp } = await import('../server/app.js');
    server = createApp().listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    url = `http://127.0.0.1:${server.address().port}/spitfire.html`;
    browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

/** A page whose matching API calls wait until release() is called. */
async function heldPage(pattern) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    const held = [];
    await page.route(pattern, (route) => { held.push(route); });
    await page.goto(url);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    const release = async () => { while (!held.length) await page.waitForTimeout(20); const r = held.shift(); await r.continue().catch(() => {}); };
    return { page, errors, release, held };
}
const lines = (page) => page.$$eval('#lines input', (xs) => xs.map((x) => x.value));
const typeLine = async (page, i, text) => { await page.locator('#lines input').nth(i).fill(text); };

test('B2: a candidate answer for an older draft is discarded, not shown or applied', { skip }, async () => {
    const { page, errors, release } = await heldPage('**/api/spitfire/candidates');
    await typeLine(page, 0, 'Built a vision in the dark tonight');
    await page.locator('#lines input').nth(1).focus();
    await page.click('#suggestRhyme');
    await typeLine(page, 0, 'Every scar became a reason'); // edit while the request is held
    await release();
    await page.waitForSelector('#cands >> text=draft changed while searching');
    assert.equal(await page.locator('#cands li').count(), 0);
    assert.deepEqual((await lines(page)).slice(0, 2), ['Every scar became a reason', '']);
    assert.deepEqual(errors, []);
    await page.close();
});

test('B2: a list shown before an edit is stale; picking from it inserts nothing', { skip }, async () => {
    const { page, errors, release } = await heldPage('**/api/spitfire/candidates');
    await typeLine(page, 0, 'Built a vision in the dark tonight');
    await page.locator('#lines input').nth(1).focus();
    await page.click('#suggest');
    await release();
    await page.waitForSelector('#cands li');
    await typeLine(page, 2, 'a line typed after the list arrived');
    assert.ok(await page.locator('#cands li.stale').count() > 0);
    await page.locator('#cands li').first().click();
    assert.match(await page.textContent('#status'), /draft changed/i);
    assert.deepEqual(await lines(page), ['Built a vision in the dark tonight', '', 'a line typed after the list arrived', '']);
    assert.deepEqual(errors, []);
    await page.close();
});

test('B2: a pick goes to the line it was asked for, by id, never into user text', { skip }, async () => {
    const { page, errors, release } = await heldPage('**/api/spitfire/candidates');
    await typeLine(page, 0, 'Built a vision in the dark tonight');
    await page.locator('#lines input').nth(2).focus();
    await page.click('#suggest');
    await release();
    await page.waitForSelector('#cands li');
    await page.locator('#lines input').nth(0).focus(); // moving focus is not an edit
    const pick = (await page.locator('#cands li').first().innerText()).split('\n')[0];
    await page.locator('#cands li').first().click();
    const ls = await lines(page);
    assert.equal(ls[0], 'Built a vision in the dark tonight');
    assert.equal(ls[2], pick);
    assert.deepEqual(errors, []);
    await page.close();
});

test('B2: Generate held, then Clear: nothing from the old draft is inserted', { skip }, async () => {
    const { page, errors, release } = await heldPage('**/api/spitfire/fill');
    await typeLine(page, 0, 'Built a vision in the dark tonight');
    await page.click('#generate');
    await page.click('#clear');
    await release();
    await page.waitForTimeout(300);
    assert.deepEqual(await lines(page), ['', '', '', '']);
    assert.match(await page.textContent('#status'), /Cleared|Nothing was applied/);
    assert.deepEqual(errors, []);
    await page.close();
});

test('B2: Generate held, then an edit: no fill is applied to the changed draft', { skip }, async () => {
    const { page, errors, release } = await heldPage('**/api/spitfire/fill');
    await typeLine(page, 0, 'Built a vision in the dark tonight');
    await page.click('#generate');
    await typeLine(page, 1, 'my own second line');
    await release();
    await page.waitForFunction(() => !document.querySelector('#generate').disabled);
    assert.deepEqual(await lines(page), ['Built a vision in the dark tonight', 'my own second line', '', '']);
    assert.match(await page.textContent('#status'), /Nothing was applied/);
    assert.deepEqual(errors, []);
    await page.close();
});

test('B2: out-of-order answers: only the latest request is shown', { skip }, async () => {
    const { page, errors, release, held } = await heldPage('**/api/spitfire/candidates');
    await typeLine(page, 0, 'Built a vision in the dark tonight');
    await page.locator('#lines input').nth(1).focus();
    await page.click('#suggest');
    while (held.length < 1) await page.waitForTimeout(20);
    const first = held.shift();
    await page.click('#suggestRhyme');
    await release(); // the second answers first
    await page.waitForSelector('#cands >> text=Rhymes with');
    await first.continue().catch(() => {}); // the first, aborted, arrives late
    await page.waitForTimeout(300);
    assert.match(await page.textContent('#cands'), /Rhymes with "tonight"/);
    assert.deepEqual(errors, []);
    await page.close();
});

test('B1: Refresh in the page shows lines not shown before', { skip }, async () => {
    const page = await browser.newPage();
    await page.goto(url);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await typeLine(page, 0, 'Built a vision in the dark tonight');
    await page.locator('#lines input').nth(1).focus();
    await page.click('#suggest');
    await page.waitForSelector('#cands li');
    const texts = async () => (await page.$$eval('#cands li', (xs) => xs.map((x) => x.firstChild.textContent)));
    const a = await texts();
    await page.click('#refresh');
    await page.waitForSelector('#cands >> text=shown before');
    const b = await texts();
    assert.ok(b.length > 0);
    assert.equal(a.filter((x) => b.includes(x)).length, 0, 'refresh repeated a line');
    await page.close();
});

test('first use: type a line and Continue verse without selecting a blank row', { skip }, async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    const first = 'The streetlights followed me home tonight';
    await typeLine(page, 0, first);
    const req = page.waitForRequest('**/api/spitfire/candidates');
    await page.click('#suggest');
    const body = (await req).postDataJSON();
    assert.equal(body.slot, 1);
    assert.equal(body.lines[0], first);
    await page.waitForSelector('#cands li');
    const picked = await page.locator('#cands li').first().evaluate(el => el.firstChild.textContent);
    await page.locator('#cands li').first().click();
    assert.deepEqual((await lines(page)).slice(0, 2), [first, picked]);
    assert.equal(await page.locator('#lines input').nth(1).evaluate(el => document.activeElement === el), true);
    assert.deepEqual(errors, []);
    await page.close();
});
test('first use: default rhyme anchor is the line just written, without extra focus', { skip }, async () => {
    const page = await browser.newPage();
    await page.goto(url);
    const first = 'I took the long way home tonight';
    await typeLine(page, 0, first);
    const req = page.waitForRequest('**/api/spitfire/candidates');
    const resp = page.waitForResponse('**/api/spitfire/candidates');
    await page.click('#suggestRhyme');
    const body = (await req).postDataJSON();
    assert.equal(body.slot, 1); assert.equal(body.anchor, 'tonight');
    const data = await (await resp).json();
    assert.equal(data.anchor, 'tonight'); assert.ok(data.candidates.length);
    assert.ok(data.candidates.every(c => c.components.rhyme >= 0.7));
    await page.locator('#cands li').first().click();
    assert.equal((await lines(page))[0], first);
    assert.notEqual((await lines(page))[1], '');
    await page.close();
});
test('continuing a middle or final written row inserts without overwriting later text', { skip }, async () => {
    const page = await browser.newPage();
    await page.goto(url);
    await typeLine(page, 0, 'Rain on my windshield tonight');
    await typeLine(page, 1, 'My second line must stay');
    await page.locator('#lines input').nth(0).focus();
    const req = page.waitForRequest('**/api/spitfire/candidates');
    await page.click('#suggest');
    const body = (await req).postDataJSON();
    assert.equal(body.slot, 1); assert.equal(body.lines[1], ''); assert.equal(body.lines[2], 'My second line must stay');
    await page.locator('#cands li').first().click();
    assert.equal((await lines(page))[2], 'My second line must stay');
    const finalIndex = (await lines(page)).length - 1;
    await typeLine(page, finalIndex, 'Still walking through the night');
    const req2 = page.waitForRequest('**/api/spitfire/candidates');
    await page.click('#suggest');
    assert.equal((await req2).postDataJSON().slot, finalIndex + 1);
    await page.locator('#cands li').first().click();
    assert.equal((await lines(page))[finalIndex], 'Still walking through the night');
    assert.notEqual((await lines(page))[finalIndex + 1], '');
    await page.close();
});
