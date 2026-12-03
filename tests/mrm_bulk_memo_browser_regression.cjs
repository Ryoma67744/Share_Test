'use strict';
// Exercise the real bulk grid and local backend; cloud requests use an isolated
// synthetic endpoint so this regression cannot contact an actual account.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const fixtureOrigin = 'https://mrm-memo-fixture.invalid';

async function openGrid(page) {
  await page.locator('#btn-import-excel').click();
  // The modal schedules focus before it inserts the editable grid.
  await page.waitForFunction(() => document.activeElement === document.querySelector('#modal-host [data-bulk-tags]'));
  const keys = await page.locator('[data-pgrid-body] tr').first().locator('[data-cell]').evaluateAll(nodes => nodes.map(node => node.dataset.cell));
  assert.deepEqual(keys, ['name', 'precursor', 'product', 'cv', 'ce', 'note', 'tags', 'polarity', 'check_level', 'shelf']);
  const headings = await page.locator('.pgrid thead th').allTextContents();
  assert.equal(headings[keys.indexOf('note') + 1], 'Memo', 'Memo appears immediately left of the tag column');
}

async function paste(page, text) {
  await page.locator('[data-cell="name"]').first().evaluate((input, value) => {
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', value);
    input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }));
  }, text);
}

async function submit(page) {
  const completion = page.waitForEvent('dialog');
  const clicking = page.locator('#modal-host [data-modal-ok]').click();
  const dialog = await completion;
  assert.equal(dialog.type(), 'alert');
  assert.match(dialog.message(), /登録完了|Registration complete/);
  await dialog.accept();
  await clicking;
  await page.waitForFunction(() => document.getElementById('modal-host').children.length === 0);
}

async function compound(page, name) {
  return page.evaluate(value => library.find(item => item.name === value), name);
}

function makeCloudFixture(calls) {
  const compounds = [];
  return function rpc(name, args) {
    calls.push({ name, args });
    if (name === 'verify_master_pw') return args._pw === 'fixture-password';
    if (name === 'list_mrm_library') return compounds;
    if (name === 'list_mrm_sets') return [];
    assert.equal(name, 'register_measured_compound', 'Only the intended write RPC is used');
    assert.equal(args._master_pw, 'fixture-password');
    let item = compounds.find(value => value.name === args._name);
    if (!item) {
      item = { id: 'compound-' + (compounds.length + 1), serial_no: compounds.length + 1,
        name: args._name, tags: [], note: null, polarity: args._polarity,
        check_level: args._check_level || 'unchecked', shelf: args._shelf || 'main', transitions: [] };
      compounds.push(item);
    }
    item.tags = [...new Set(item.tags.concat(args._tags || []))];
    if (args._note) item.note = args._note;
    const values = { precursor: args._precursor, product: args._product, ce: args._ce, cv: args._cv };
    let transition = item.transitions.find(value => Object.keys(values).every(key => value[key] === values[key]));
    if (!transition) {
      transition = { id: item.id + '-transition-' + (item.transitions.length + 1), compound_id: item.id, ...values, usages: [] };
      item.transitions.push(transition);
    }
    return { ok: true, compound_id: item.id, transition_id: transition.id };
  };
}

async function exercise(browser, origin, mode) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [], unexpected = [], calls = [];
  const cloud = makeCloudFixture(calls);
  page.on('pageerror', error => errors.push(error.message));
  await context.addInitScript(() => localStorage.setItem('desi:ui:lang', 'ja'));
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.href === origin + '/runtime-config.js') {
      const config = mode === 'offline' ? { mode } : { mode, cloud: { url: fixtureOrigin, anonKey: 'fixture-only-key' } };
      return route.fulfill({ contentType: 'text/javascript', body: 'window.DESI_BUILD_CONFIG=Object.freeze(' + JSON.stringify(config) + ');' });
    }
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    if (mode !== 'online' || url.origin !== fixtureOrigin) { unexpected.push(url.href); return route.abort(); }
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,GET,OPTIONS' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const name = url.pathname.split('/').pop(), args = request.postDataJSON() || {};
    try {
      return route.fulfill({ contentType: 'application/json', headers, body: JSON.stringify(cloud(name, args)) });
    } catch (error) {
      errors.push(error.message);
      return route.fulfill({ status: 400, contentType: 'application/json', headers, body: JSON.stringify({ message: error.message }) });
    }
  });
  try {
    await page.goto(origin + '/mrm.html');
    if (mode === 'online') {
      await page.locator('#modal-host [name="pw"]').fill('fixture-password');
      await page.locator('#modal-host [data-modal-ok]').click();
    }
    await page.waitForFunction(() => typeof library !== 'undefined' && document.getElementById('lib').textContent.includes('まだ登録がありません'));

    // Direct entry, including text that must survive translation and HTML escaping.
    const originalMemo = '試薬 Lot A <b>memo</b>, punctuation stays';
    await openGrid(page);
    const direct = { name: 'Direct memo fixture', precursor: '205.1', product: '188.1', cv: '14', ce: '8.3', note: originalMemo, tags: 'アミノ酸, Tryp group' };
    for (const [key, value] of Object.entries(direct)) await page.locator('[data-cell="' + key + '"]').first().fill(value);
    await page.locator('[data-cell="polarity"]').first().selectOption('+');
    await page.locator('[data-cell="check_level"]').first().selectOption('std');
    await page.evaluate(() => { window.memoDraftNode = document.querySelector('[data-cell="note"]'); AppI18n.setLocale('en'); });
    assert.equal(await page.locator('[data-cell="note"]').first().inputValue(), originalMemo);
    assert.deepEqual(await page.evaluate(() => AppI18n.getMissingKeys()), [], 'Memo instructions have an English translation');
    await page.evaluate(() => AppI18n.setLocale('ja'));
    assert.equal(await page.evaluate(() => memoDraftNode === document.querySelector('[data-cell="note"]')), true);
    await submit(page);
    let saved = await compound(page, direct.name);
    assert.equal(saved.note, originalMemo);
    assert.deepEqual(saved.tags, ['アミノ酸', 'Tryp group']);
    assert.equal(saved.polarity, '+');
    assert.equal(saved.check_level, 'std');
    assert.deepEqual(['precursor', 'product', 'cv', 'ce'].map(key => saved.transitions[0][key]), [205.1, 188.1, 14, 8.3]);
    assert.equal(await page.locator('#lib .whitespace-pre-line').first().textContent(), originalMemo);
    assert.equal(await page.locator('#lib .whitespace-pre-line b').count(), 0, 'A memo is displayed as text, never HTML');

    // Header remapping must preserve scientific values when Memo and CE/CV move.
    for (const alias of ['Memo', 'note', 'メモ']) {
      const name = 'Header fixture ' + alias, memo = 'memo for ' + alias;
      await openGrid(page);
      await paste(page, ['化合物名', 'CE', 'Product', alias, 'Precursor', 'タグ(分類)', 'CV'].join('\t')
        + '\n' + [name, '9.5', '120.2', memo, '166.1', '分類 A,分類 B', '22'].join('\t'));
      assert.equal(await page.locator('[data-cell="note"]').first().inputValue(), memo);
      assert.equal(await page.locator('[data-cell="tags"]').first().inputValue(), '分類 A,分類 B');
      await submit(page);
      saved = await compound(page, name);
      assert.equal(saved.note, memo);
      assert.deepEqual(['precursor', 'product', 'cv', 'ce'].map(key => saved.transitions[0][key]), [166.1, 120.2, 22, 9.5]);
    }

    // Old headered tables without Memo still map Tags correctly. A blank memo
    // must not erase the existing compound note during re-registration.
    await openGrid(page);
    await paste(page, '化合物名\tPrecursor\tProduct\tCV\tCE\tTags\nDirect memo fixture\t205.1\t188.1\t14\t8.3\t追加分類');
    assert.equal(await page.locator('[data-cell="note"]').first().inputValue(), '');
    assert.equal(await page.locator('[data-cell="tags"]').first().inputValue(), '追加分類');
    await submit(page);
    saved = await compound(page, direct.name);
    assert.equal(saved.note, originalMemo);
    assert.equal(saved.transitions.length, 1);
    assert.ok(saved.tags.includes('追加分類'));

    // Headerless input follows the visible new seven-text-column order.
    await openGrid(page);
    await paste(page, 'Headerless fixture\t132.1\t86.1\t18\t7\tnew-order memo\tBCAA');
    await submit(page);
    assert.equal((await compound(page, 'Headerless fixture')).note, 'new-order memo');

    await page.reload();
    await page.waitForFunction(value => typeof library !== 'undefined' && library.some(item => item.name === 'Direct memo fixture' && item.note === value), originalMemo);
    assert.equal((await compound(page, 'Headerless fixture')).note, 'new-order memo');
    if (mode === 'offline') {
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem(DesiLocalMrm.storageKey)));
      assert.equal(stored.compounds.find(item => item.name === direct.name).note, originalMemo);
      assert.equal(calls.length, 0, 'Offline registration never calls the cloud');
    } else {
      const writes = calls.filter(call => call.name === 'register_measured_compound');
      assert.equal(writes.length, 6);
      assert.equal(writes[0].args._note, originalMemo, 'The cloud receives Memo as the compound _note argument');
      assert.equal(writes[4].args._note, null, 'Blank grid Memo is sent as optional null');
      assert.equal(writes[5].args._note, 'new-order memo');
    }
    assert.deepEqual(await page.evaluate(() => AppI18n.getMissingKeys()), []);
    assert.deepEqual(unexpected, [], 'No request reaches a real cloud service');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

async function main() {
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const file = path.resolve(root, '.' + (pathname === '/' ? '/mrm.html' : pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    try {
      res.setHeader('Content-Type', ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream');
      res.end(fs.readFileSync(file));
    } catch (_) { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
    const origin = 'http://127.0.0.1:' + server.address().port;
    await exercise(browser, origin, 'offline');
    await exercise(browser, origin, 'online');
    console.log('MRM bulk Memo browser regression: PASS (column order, direct/TSV input, language preservation, local persistence, isolated cloud payloads)');
  } finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
