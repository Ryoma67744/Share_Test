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
const sharedMemo = 'Legacy compound annotation';
const seedCompound = { id: 'compound-glycine', serial_no: 1, name: 'opt_Glycine',
  tags: [], note: sharedMemo, polarity: '+', check_level: 'std', shelf: 'main', transitions: [] };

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

function transitionAt(item, ce, cv) {
  const matches = item.transitions.filter(transition => transition.ce === ce && transition.cv === cv);
  assert.equal(matches.length, 1, 'Exactly one transition matches CE ' + ce + '/CV ' + cv);
  return matches[0];
}

async function visibleTransitionRow(page, id) {
  const row = page.locator('.tr-table tbody tr').filter({ has: page.locator('input.tr-select[data-tid="' + id + '"]') }).first();
  const details = row.locator('xpath=ancestor::details[contains(concat(" ", normalize-space(@class), " "), " cpd ")][1]');
  if (!await details.evaluate(element => element.open)) await details.locator(':scope > summary').click();
  await row.waitFor({ state: 'visible' });
  return row;
}

async function assertDisplayedMemo(page, transition, expected) {
  const row = await visibleTransitionRow(page, transition.id);
  const table = row.locator('xpath=ancestor::table[1]');
  const headings = await table.locator('thead th').allTextContents();
  assert.equal(headings.length, 9);
  assert.deepEqual(headings.slice(4, 7), ['CV', 'Memo', 'Role'], 'Registered MRM rows display Memo immediately after CV');
  assert.equal(await row.locator(':scope > td').count(), headings.length);
  assert.equal(await row.locator('xpath=following-sibling::tr[1]/td').getAttribute('colspan'), String(headings.length));
  const cell = row.locator('td.transition-memo');
  assert.equal(await cell.isVisible(), true, 'The transition Memo is visible in the registered list');
  assert.equal(await cell.textContent(), expected);
  assert.equal(await cell.locator('b, img, script, textarea').count(), 0, 'Memo markup remains literal text');
}

function makeCloudFixture(calls) {
  const compounds = [JSON.parse(JSON.stringify(seedCompound))];
  return function rpc(name, args) {
    calls.push({ name, args });
    if (name === 'verify_master_pw') return args._pw === 'fixture-password';
    if (name === 'list_mrm_library') return compounds;
    if (name === 'list_mrm_sets') return [];
    assert.equal(args._master_pw, 'fixture-password');
    if (name === 'update_transition') {
      const transition = compounds.flatMap(item => item.transitions).find(value => value.id === args._id);
      assert.ok(transition, 'The transition editor updates an existing row');
      for (const key of ['precursor', 'product', 'ce', 'cv', 'role', 'is_recommended', 'intensity_note', 'note']) transition[key] = args['_' + key];
      return null;
    }
    assert.equal(name, 'register_measured_compound', 'Only the intended registration/edit RPCs are used');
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
      transition = { id: item.id + '-transition-' + (item.transitions.length + 1), compound_id: item.id,
        ...values, note: null, intensity_note: null, role: null, is_recommended: false, usages: [] };
      item.transitions.push(transition);
    }
    if (args._transition_note) transition.note = args._transition_note;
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
    if (mode === 'offline') {
      await page.waitForFunction(() => typeof library !== 'undefined' && document.getElementById('lib').textContent.includes('まだ登録がありません'));
      await page.evaluate(async seed => {
        await DesiLocalMrm.importDocument({ format: 'desi-offline-mrm', version: 1, compounds: [seed], sets: [], template: null, ignored: [] });
        await loadLibrary();
      }, seedCompound);
    }
    await page.waitForFunction(() => typeof library !== 'undefined' && library.some(item => item.name === 'opt_Glycine'));

    // The reported case: one compound, two conditions, and two distinct Memos.
    // Seed a separate compound note so a write to the wrong level is detected.
    await openGrid(page);
    const directRows = [
      { name: 'opt_Glycine', precursor: '76.1', product: '30.2', cv: '26', ce: '6', note: '(Glycine2)', tags: 'Amino acids' },
      { name: 'opt_Glycine', precursor: '76.1', product: '30.2', cv: '15', ce: '3', note: 'Glycine1', tags: 'Amino acids' },
    ];
    for (const [index, data] of directRows.entries()) {
      for (const [key, value] of Object.entries(data)) await page.locator('[data-cell="' + key + '"]').nth(index).fill(value);
    }
    await page.evaluate(() => { window.memoDraftNode = document.querySelector('[data-cell="note"]'); AppI18n.setLocale('en'); });
    assert.equal(await page.locator('[data-cell="note"]').first().inputValue(), '(Glycine2)');
    assert.equal(await page.locator('[data-cell="note"]').nth(1).inputValue(), 'Glycine1');
    assert.deepEqual(await page.evaluate(() => AppI18n.getMissingKeys()), [], 'Memo instructions have an English translation');
    await page.evaluate(() => AppI18n.setLocale('ja'));
    assert.equal(await page.evaluate(() => memoDraftNode === document.querySelector('[data-cell="note"]')), true);
    await submit(page);
    let saved = await compound(page, 'opt_Glycine');
    assert.equal(await page.evaluate(() => library.filter(item => item.name === 'opt_Glycine').length), 1);
    assert.equal(saved.transitions.length, 2);
    assert.equal(saved.note, sharedMemo, 'Numeric bulk rows never overwrite the shared compound memo');
    assert.deepEqual(saved.tags, ['Amino acids']);
    assert.equal(saved.polarity, '+');
    assert.equal(saved.check_level, 'std');
    const secondCondition = transitionAt(saved, 6, 26), firstCondition = transitionAt(saved, 3, 15);
    assert.equal(secondCondition.note, '(Glycine2)');
    assert.equal(firstCondition.note, 'Glycine1');
    await assertDisplayedMemo(page, secondCondition, '(Glycine2)');
    await assertDisplayedMemo(page, firstCondition, 'Glycine1');
    assert.match(await page.locator('#lib').innerText(), /化合物メモ/);
    assert.match(await page.locator('#lib').innerText(), /Legacy compound annotation/);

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
      assert.equal(saved.note, null);
      assert.equal(saved.transitions[0].note, memo);
      assert.deepEqual(['precursor', 'product', 'cv', 'ce'].map(key => saved.transitions[0][key]), [166.1, 120.2, 22, 9.5]);
    }

    // Headerless input follows the visible new seven-text-column order.
    await openGrid(page);
    await paste(page, 'Headerless fixture\t132.1\t86.1\t18\t7\tnew-order memo\tBCAA');
    await submit(page);
    assert.equal((await compound(page, 'Headerless fixture')).transitions[0].note, 'new-order memo');

    // Prepare independent transition metadata, then edit only Memo through the
    // real transition form. It must neither display nor update the shared note.
    await page.evaluate(async id => {
      const item = library.find(compound => compound.name === 'opt_Glycine');
      const transition = item.transitions.find(value => value.id === id);
      await SupabaseClient.updateTransition(_readCachedMasterPw(), id,
        { ...transition, role: '確認', is_recommended: true, intensity_note: 'Separate intensity annotation' });
      await loadLibrary();
    }, secondCondition.id);
    const editedMemo = '改訂 (Glycine2)\n<b>literal</b> & "quoted" </textarea><script>window.memoInjected=true</script>';
    let row = await visibleTransitionRow(page, secondCondition.id);
    await row.locator('[data-action="edit-transition"]').click();
    await page.waitForFunction(() => document.activeElement === document.querySelector('#modal-host [name="precursor"]'));
    // The implicit label can include the textarea's initial text in its
    // accessible name. Locate the field by its stable form name, then verify
    // its visible label independently from the saved memo value.
    const memoEditor = page.locator('#modal-host textarea[name="note"]');
    assert.equal(await memoEditor.locator('xpath=ancestor::label[1]').locator('span[data-i18n="Memo"]').innerText(), 'Memo');
    assert.equal(await memoEditor.inputValue(), '(Glycine2)');
    assert.equal(await page.locator('#modal-host [name="intensity_note"]').inputValue(), 'Separate intensity annotation');
    await memoEditor.fill(editedMemo);
    await page.evaluate(() => { window.transitionMemoDraft = document.querySelector('#modal-host [name="note"]'); AppI18n.setLocale('en'); });
    assert.equal(await memoEditor.inputValue(), editedMemo);
    assert.deepEqual(await page.evaluate(() => AppI18n.getMissingKeys()), []);
    await page.evaluate(() => AppI18n.setLocale('ja'));
    assert.equal(await page.evaluate(() => transitionMemoDraft === document.querySelector('#modal-host [name="note"]')), true);
    await page.locator('#modal-host [data-modal-ok]').click();
    await page.waitForFunction(({ id, note }) => library.some(item => item.transitions.some(transition => transition.id === id && transition.note === note)),
      { id: secondCondition.id, note: editedMemo });
    saved = await compound(page, 'opt_Glycine');
    const edited = transitionAt(saved, 6, 26);
    assert.equal(edited.note, editedMemo);
    assert.equal(edited.intensity_note, 'Separate intensity annotation');
    assert.equal(edited.role, '確認');
    assert.equal(edited.is_recommended, true);
    assert.equal(transitionAt(saved, 3, 15).note, 'Glycine1');
    assert.equal(saved.note, sharedMemo);
    await assertDisplayedMemo(page, edited, editedMemo);
    row = await visibleTransitionRow(page, edited.id);
    assert.equal(await row.locator(':scope > td').nth(7).textContent(), 'Separate intensity annotation');
    assert.equal(await page.evaluate(() => window.memoInjected), undefined);

    // Updating the second numeric condition must not touch the first Memo.
    await openGrid(page);
    await paste(page, '化合物名\tPrecursor\tProduct\tCV\tCE\tMemo\tTags\nopt_Glycine\t76.1\t30.2\t15\t3\tGlycine1 revised\tAmino acids');
    await submit(page);
    saved = await compound(page, 'opt_Glycine');
    assert.equal(transitionAt(saved, 3, 15).note, 'Glycine1 revised');
    assert.equal(transitionAt(saved, 6, 26).note, editedMemo);

    // Old headered tables have no Memo column. Re-registering both conditions
    // with blank Memos preserves each distinct saved note and its metadata.
    await openGrid(page);
    await paste(page, '化合物名\tPrecursor\tProduct\tCV\tCE\tTags\nopt_Glycine\t76.1\t30.2\t26\t6\t追加分類\nopt_Glycine\t76.1\t30.2\t15\t3\t追加分類');
    assert.equal(await page.locator('[data-cell="note"]').first().inputValue(), '');
    assert.equal(await page.locator('[data-cell="tags"]').first().inputValue(), '追加分類');
    await submit(page);
    saved = await compound(page, 'opt_Glycine');
    assert.equal(saved.transitions.length, 2);
    assert.equal(transitionAt(saved, 6, 26).note, editedMemo);
    assert.equal(transitionAt(saved, 3, 15).note, 'Glycine1 revised');
    assert.equal(saved.note, sharedMemo);
    assert.ok(saved.tags.includes('追加分類'));

    await page.reload();
    await page.waitForFunction(value => typeof library !== 'undefined' && library.some(item => item.name === 'opt_Glycine' && item.transitions.some(transition => transition.note === value)), editedMemo);
    saved = await compound(page, 'opt_Glycine');
    assert.equal(saved.note, sharedMemo);
    assert.equal(saved.transitions.length, 2);
    assert.deepEqual(saved.transitions.map(value => [value.precursor, value.product, value.ce, value.cv]).sort((a, b) => a[2] - b[2]),
      [[76.1, 30.2, 3, 15], [76.1, 30.2, 6, 26]]);
    await assertDisplayedMemo(page, transitionAt(saved, 6, 26), editedMemo);
    await assertDisplayedMemo(page, transitionAt(saved, 3, 15), 'Glycine1 revised');
    assert.equal(transitionAt(saved, 6, 26).intensity_note, 'Separate intensity annotation');
    assert.equal(await page.evaluate(() => window.memoInjected), undefined);
    assert.equal((await compound(page, 'Headerless fixture')).transitions[0].note, 'new-order memo');
    if (mode === 'offline') {
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem(DesiLocalMrm.storageKey)));
      const storedCompound = stored.compounds.find(item => item.name === 'opt_Glycine');
      assert.equal(storedCompound.note, sharedMemo);
      assert.equal(transitionAt(storedCompound, 6, 26).note, editedMemo);
      assert.equal(transitionAt(storedCompound, 3, 15).note, 'Glycine1 revised');
      assert.equal(calls.length, 0, 'Offline registration never calls the cloud');
    } else {
      const writes = calls.filter(call => call.name === 'register_measured_compound');
      assert.ok(writes.every(call => call.args._note === null), 'Numeric bulk rows leave the legacy compound _note argument empty');
      assert.equal(writes[0].args._transition_note, '(Glycine2)');
      assert.equal(writes[1].args._transition_note, 'Glycine1');
      assert.deepEqual(writes.slice(-2).map(call => call.args._transition_note), [null, null], 'Blank Memo preserves the matching transition');
      assert.ok(writes.some(call => call.args._transition_note === 'new-order memo'));
      const editedCall = calls.find(call => call.name === 'update_transition' && call.args._note === editedMemo);
      assert.equal(editedCall.args._id, secondCondition.id, 'The existing transition edit RPC receives its own Memo');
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
    console.log('MRM bulk Memo browser regression: PASS (per-transition notes, registered rows, direct/TSV input, edit/reload, escaping, local persistence, isolated cloud payloads)');
  } finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
