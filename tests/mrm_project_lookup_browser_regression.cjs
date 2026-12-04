'use strict';
// Real MRM page with synthetic online responses and actual offline IndexedDB.
// All external requests are blocked except the isolated mock RPC endpoint.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const fixtureOrigin = 'https://mrm-project-lookup-fixture.invalid';
const compoundName = 'opt_Glycine <b>literal</b> & "quoted"';
const highName = 'Different name <img src=x onerror="window.lookupInjected=true">';
const highProjectName = 'High condition <b>literal</b>';

function transition(id, ce, cv, extra = {}) {
  return { id, precursor: 76.1, product: 30.2, ce, cv, role: null,
    note: 'Memo does not identify a measured project', intensity_note: null,
    is_recommended: false, usages: [], ...extra };
}

function fixtureCompounds() {
  return [
    { id: 'compound-glycine', name: compoundName, polarity: '+', transitions: [
      transition('transition-high', 6, 26), transition('transition-low', 3, 15),
    ] },
    { id: 'compound-partial', name: 'Partial conditions', polarity: '+', transitions: [
      transition('transition-partial-ready', 10, 20, { precursor: 200 }),
      transition('transition-partial-missing', 10, null),
    ] },
    { id: 'compound-incomplete', name: 'Incomplete condition', polarity: '+', transitions: [
      transition('transition-incomplete', null, null),
    ] },
    { id: 'compound-empty', name: 'No registered conditions', polarity: '+', transitions: [] },
    { id: 'compound-unmatched', name: 'No matching project', polarity: '+', transitions: [
      transition('transition-unmatched', 99, 99),
    ] },
  ].map((compound, index) => ({ serial_no: index + 1, tags: [], note: null,
    check_level: 'std', shelf: 'main', ...compound,
    transitions: compound.transitions.map(row => ({ ...row, compound_id: compound.id })) }));
}

function project(slug, displayName, ids, compounds = ['Unrelated measured alias']) {
  return { slug, display_name: displayName, is_public: slug !== 'project-low',
    compounds, matched_transition_ids: ids };
}

function onlineResult(args) {
  if (args._compound_id === 'compound-glycine') {
    const ids = args._transition_id ? [args._transition_id] : ['transition-high', 'transition-low'];
    const high = ids.includes('transition-high'), low = ids.includes('transition-low');
    return {
      query_status: 'complete', queried_transition_ids: ids, incomplete_transition_ids: [],
      skipped_measured_layers: 2,
      projects: [
        ...(high ? [project('project-high', highProjectName, ['transition-high'], [highName])] : []),
        ...(low ? [project('project-low', 'Low condition only', ['transition-low'])] : []),
        ...(high ? [project('project-shared', 'Shared project', ['transition-high'])] : []),
      ],
      // A project may be confirmed for one transition and unconfirmed for another.
      unconfirmed_projects: [
        ...(high ? [project('project-unknown', 'Unknown polarity', ['transition-high'])] : []),
        ...(low ? [project('project-shared', 'Shared project', ['transition-low'])] : []),
      ],
    };
  }
  if (args._compound_id === 'compound-partial') return {
    query_status: 'partial', queried_transition_ids: ['transition-partial-ready'],
    incomplete_transition_ids: ['transition-partial-missing'], skipped_measured_layers: 0,
    projects: [], unconfirmed_projects: [],
  };
  if (args._compound_id === 'compound-incomplete' || args._compound_id === 'compound-empty') return {
    query_status: 'incomplete', queried_transition_ids: [],
    incomplete_transition_ids: args._compound_id === 'compound-empty' ? [] : ['transition-incomplete'],
    skipped_measured_layers: 0, projects: [], unconfirmed_projects: [],
  };
  return { query_status: 'complete', queried_transition_ids: ['transition-unmatched'],
    incomplete_transition_ids: [], skipped_measured_layers: 0, projects: [], unconfirmed_projects: [] };
}

function holdNextLookup(fixture) {
  let start, release;
  const gate = { started: new Promise(resolve => { start = resolve; }),
    released: new Promise(resolve => { release = resolve; }), start, release };
  fixture.nextGate = gate;
  fixture.gates.push(gate);
  return gate;
}

async function lookupButton(page, compoundId, transitionId) {
  const selector = '[data-action="show-projects"][data-cid="' + compoundId + '"]'
    + (transitionId ? '[data-tid="' + transitionId + '"]' : ':not([data-tid])');
  const button = page.locator('#lib ' + selector).first();
  if (transitionId) {
    const details = button.locator('xpath=ancestor::details[contains(concat(" ", normalize-space(@class), " "), " cpd ")][1]');
    if (!await details.evaluate(element => element.open)) await details.locator(':scope > summary').click();
  }
  return button;
}

async function waitForLookup(page) {
  await page.waitForFunction(() => {
    const popover = document.querySelector('.proj-popover');
    return popover && popover.style.display !== 'none' && popover.getAttribute('aria-busy') === 'false';
  });
}

async function openLookup(page, compoundId, transitionId) {
  // A floating result may overlap the next row. Exercise the delegated button
  // event directly so race tests do not depend on popover screen coordinates.
  await (await lookupButton(page, compoundId, transitionId)).evaluate(button => button.click());
  await waitForLookup(page);
  return page.locator('.proj-popover');
}

async function reloadLibrary(page) {
  await page.evaluate(() => loadLibrary());
}

async function createContext(browser, origin, mode) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const fixture = { compounds: fixtureCompounds(), calls: [], errors: [], unexpected: [], nextGate: null, gates: [], failNext: false };
  page.on('pageerror', error => fixture.errors.push(error.message));
  await context.addInitScript(() => localStorage.setItem('desi:ui:lang', 'ja'));
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.href === origin + '/runtime-config.js') {
      const config = mode === 'offline' ? { mode } : { mode, cloud: { url: fixtureOrigin, anonKey: 'fixture-only-key' } };
      return route.fulfill({ contentType: 'text/javascript', body: 'window.DESI_BUILD_CONFIG=Object.freeze(' + JSON.stringify(config) + ');' });
    }
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    if (mode !== 'online' || url.origin !== fixtureOrigin) { fixture.unexpected.push(url.href); return route.abort(); }
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,GET,OPTIONS' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const name = url.pathname.split('/').pop(), args = request.postDataJSON() || {};
    fixture.calls.push({ name, args });
    let result;
    if (name === 'verify_master_pw') result = args._pw === 'fixture-password';
    else if (name === 'list_mrm_library') result = fixture.compounds;
    else if (name === 'list_mrm_sets') result = [];
    else if (name === 'update_transition') {
      const row = fixture.compounds.flatMap(item => item.transitions).find(item => item.id === args._id);
      assert.ok(row, 'Editing addresses an existing transition');
      for (const key of ['precursor', 'product', 'ce', 'cv', 'role', 'is_recommended', 'intensity_note', 'note']) row[key] = args['_' + key];
      result = null;
    } else if (name === 'search_projects_by_mrm_master') {
      assert.deepEqual(Object.keys(args).sort(), ['_compound_id', '_include_private', '_master_pw', '_transition_id']);
      assert.equal(args._master_pw, 'fixture-password');
      assert.equal(args._include_private, true);
      const gate = fixture.nextGate;
      fixture.nextGate = null;
      result = onlineResult(args);
      if (gate) { gate.start(args); await gate.released; }
      if (fixture.failNext) {
        fixture.failNext = false;
        return route.fulfill({ status: 400, contentType: 'application/json', headers,
          body: JSON.stringify({ message: 'Synthetic lookup failure' }) });
      }
    } else {
      fixture.unexpected.push('Unmocked RPC: ' + name);
      return route.fulfill({ status: 400, contentType: 'application/json', headers, body: '{"message":"Unexpected fixture RPC"}' });
    }
    return route.fulfill({ contentType: 'application/json', headers, body: JSON.stringify(result) });
  });
  await page.goto(origin + '/mrm.html');
  if (mode === 'online') {
    await page.locator('#modal-host [name="pw"]').fill('fixture-password');
    await page.locator('#modal-host [data-modal-ok]').click();
    await page.waitForFunction(() => typeof library !== 'undefined' && library.some(item => item.id === 'compound-glycine'));
  } else {
    await page.waitForFunction(() => typeof library !== 'undefined' && document.getElementById('lib').textContent.includes('まだ登録がありません'));
    await page.evaluate(async compounds => {
      await DesiLocalMrm.importDocument({ format: 'desi-offline-mrm', version: 1, compounds, sets: [], template: null, ignored: [] });
      await loadLibrary();
    }, fixture.compounds);
  }
  // Observe completion, without replacing the RPC or changing its arguments.
  await page.evaluate(() => {
    window.lookupCompletions = 0;
    const lookup = SupabaseClient.searchProjectsByMrm;
    SupabaseClient.searchProjectsByMrm = async function (...args) {
      try { return await lookup.apply(this, args); }
      finally { ++window.lookupCompletions; }
    };
  });
  return { context, page, fixture };
}

async function assertProjectBreakdown(page) {
  const popover = page.locator('.proj-popover');
  assert.equal(await popover.locator('.pp-head').textContent(), compoundName);
  assert.match(await popover.innerText(), /76\.1 → 30\.2 \/ CE 6 \/ CV 26/);
  assert.match(await popover.innerText(), /76\.1 → 30\.2 \/ CE 3 \/ CV 15/);
  const confirmed = popover.locator('[data-project-match="confirmed"]');
  const unconfirmed = popover.locator('[data-project-match="unconfirmed"]');
  assert.deepEqual(await confirmed.locator('[data-slug]').evaluateAll(nodes => nodes.map(node => node.dataset.slug).sort()),
    ['project-high', 'project-low', 'project-shared']);
  assert.deepEqual(await unconfirmed.locator('[data-slug]').evaluateAll(nodes => nodes.map(node => node.dataset.slug).sort()),
    ['project-shared', 'project-unknown']);
  assert.equal(await confirmed.locator('li').filter({ has: page.locator('[data-slug="project-shared"]') })
    .locator('[data-matched-tid]').getAttribute('data-matched-tid'), 'transition-high');
  assert.equal(await unconfirmed.locator('li').filter({ has: page.locator('[data-slug="project-shared"]') })
    .locator('[data-matched-tid]').getAttribute('data-matched-tid'), 'transition-low');
  assert.equal(await popover.locator('b, img, script').count(), 0, 'Names and measured metadata are escaped');
  assert.equal(await page.evaluate(() => window.lookupInjected), undefined);
}

async function exerciseOnline(browser, origin) {
  const { context, page, fixture } = await createContext(browser, origin, 'online');
  const lookups = () => fixture.calls.filter(call => call.name === 'search_projects_by_mrm_master');
  try {
    await openLookup(page, 'compound-glycine');
    await assertProjectBreakdown(page);
    assert.equal(lookups().length, 1);
    assert.equal(lookups()[0].args._compound_id, 'compound-glycine');
    assert.equal(lookups()[0].args._transition_id, null, 'The compound button aggregates all its registered conditions');
    assert.match(await page.locator('.proj-popover').innerText(), /2 件は照合していません/);
    await page.keyboard.press('Escape');
    await openLookup(page, 'compound-glycine');
    assert.equal(lookups().length, 1, 'Reopening the same scope uses its cache');

    await openLookup(page, 'compound-glycine', 'transition-high');
    let popover = page.locator('.proj-popover');
    assert.equal(lookups().at(-1).args._transition_id, 'transition-high');
    assert.equal(await popover.locator('[data-slug="project-low"]').count(), 0, 'A different CE/CV row never enters this scope');
    assert.equal(await popover.locator('[data-matched-tid="transition-low"]').count(), 0);
    assert.equal(await popover.locator('[data-slug="project-high"]').innerText(), highProjectName + ' ↗');
    assert.match(await popover.innerText(), /Different name <img/);
    await openLookup(page, 'compound-glycine', 'transition-low');
    assert.equal(lookups().at(-1).args._transition_id, 'transition-low');
    assert.equal(await popover.locator('[data-slug="project-high"]').count(), 0);
    assert.equal(await popover.locator('[data-matched-tid="transition-high"]').count(), 0);
    const row = page.locator('.tr-table tbody tr').filter({ has: page.locator('.tr-select[data-tid="transition-low"]') }).first();
    assert.equal(await row.locator(':scope > td').count(), 9);
    assert.equal(await row.locator('xpath=following-sibling::tr[1]/td').getAttribute('colspan'), '9');
    assert.match(await row.locator('xpath=following-sibling::tr[1]').innerText(), /使用履歴なし/, 'Recorded usage history remains separate from numerical project lookup');

    const callsBeforeLocale = lookups().length;
    await page.evaluate(() => { window.lookupPopoverBeforeLocale = document.querySelector('.proj-popover'); AppI18n.setLocale('en'); });
    assert.equal(await page.evaluate(() => lookupPopoverBeforeLocale === document.querySelector('.proj-popover')), true);
    assert.match(await popover.innerText(), /Matching projects/);
    assert.match(await popover.innerText(), /Polarity unconfirmed/);
    assert.match(await popover.innerText(), /do not establish compound identity/);
    assert.equal(await popover.locator('.pp-head').textContent(), compoundName);
    assert.equal(lookups().length, callsBeforeLocale, 'Changing language does not repeat the query');
    assert.deepEqual(await page.evaluate(() => AppI18n.getMissingKeys()), []);

    await openLookup(page, 'compound-partial');
    assert.match(await popover.innerText(), /MRM conditions searched: 1\. Conditions skipped for missing numeric values: 1\./);
    await openLookup(page, 'compound-incomplete');
    assert.match(await popover.innerText(), /Enter all four values/);
    assert.equal(await popover.locator('[data-project-match]').count(), 0, 'An incomplete query is not reported as no matches');
    await openLookup(page, 'compound-empty');
    assert.match(await popover.innerText(), /No MRM conditions are registered/);
    await openLookup(page, 'compound-unmatched');
    assert.match(await popover.innerText(), /No matching projects/);

    const beforeReload = lookups().length;
    await reloadLibrary(page);
    assert.equal(await popover.isVisible(), false);
    await openLookup(page, 'compound-glycine');
    assert.equal(lookups().length, beforeReload + 1, 'Reload invalidates a previously cached result');

    const beforeServiceRefresh = lookups().length;
    await page.evaluate(() => expEditorServices().refreshLibrary());
    assert.equal(await page.evaluate(() => _projCache.size), 0, 'The .exp editor library refresh also clears lookup results');
    assert.equal(await popover.isVisible(), false);
    await openLookup(page, 'compound-glycine');
    assert.equal(lookups().length, beforeServiceRefresh + 1, 'The first lookup after a service refresh queries the current library');

    // The real edit flow reloads the library and must also invalidate the cache.
    await page.keyboard.press('Escape');
    const highButton = await lookupButton(page, 'compound-glycine', 'transition-high');
    await highButton.locator('xpath=ancestor::tr[1]').locator('[data-action="edit-transition"]').click();
    await page.waitForFunction(() => document.activeElement === document.querySelector('#modal-host [name="precursor"]'));
    await page.locator('#modal-host [name="note"]').fill('Edited memo remains unrelated to lookup');
    await page.locator('#modal-host [data-modal-ok]').click();
    await page.waitForFunction(() => library[0].transitions[0].note === 'Edited memo remains unrelated to lookup');
    const beforeEditLookup = lookups().length;
    await openLookup(page, 'compound-glycine');
    assert.equal(lookups().length, beforeEditLookup + 1, 'An edit clears the compound aggregate cache');

    // Complete the older request last: it must not replace the later row.
    await reloadLibrary(page);
    let gate = holdNextLookup(fixture);
    const beforeRace = await page.evaluate(() => lookupCompletions);
    await (await lookupButton(page, 'compound-glycine', 'transition-high')).evaluate(button => button.click());
    await gate.started;
    await openLookup(page, 'compound-glycine', 'transition-low');
    gate.release();
    await page.waitForFunction(n => lookupCompletions === n, beforeRace + 2);
    assert.equal(await popover.locator('[data-slug="project-high"]').count(), 0, 'Late responses cannot replace a newer row lookup');
    assert.equal(await page.evaluate(() => _projCache.has('compound-glycine:transition-high')), false);

    // Dismissal also invalidates in-flight results rather than reopening them.
    await reloadLibrary(page);
    gate = holdNextLookup(fixture);
    let completed = await page.evaluate(() => lookupCompletions);
    await (await lookupButton(page, 'compound-glycine', 'transition-high')).evaluate(button => button.click());
    await gate.started;
    await page.keyboard.press('Escape');
    gate.release();
    await page.waitForFunction(n => lookupCompletions === n, completed + 1);
    assert.equal(await popover.isVisible(), false, 'Esc keeps the popover dismissed after a response arrives');

    // Reloading while a lookup is pending must not cache that old response.
    gate = holdNextLookup(fixture);
    completed = await page.evaluate(() => lookupCompletions);
    await (await lookupButton(page, 'compound-glycine', 'transition-high')).evaluate(button => button.click());
    await gate.started;
    await reloadLibrary(page);
    gate.release();
    await page.waitForFunction(n => lookupCompletions === n, completed + 1);
    assert.equal(await popover.isVisible(), false);
    assert.equal(await page.evaluate(() => _projCache.size), 0, 'A response from before reload cannot repopulate the cache');

    // Replacing the anchor during filtering must also invalidate the request.
    gate = holdNextLookup(fixture);
    completed = await page.evaluate(() => lookupCompletions);
    await (await lookupButton(page, 'compound-glycine', 'transition-high')).evaluate(button => button.click());
    await gate.started;
    await page.evaluate(() => { searchText = 'no matching fixture name'; renderLibrary(); });
    gate.release();
    await page.waitForFunction(n => lookupCompletions === n, completed + 1);
    assert.equal(await popover.isVisible(), false);
    await page.evaluate(() => { searchText = ''; renderLibrary(); });

    fixture.failNext = true;
    await openLookup(page, 'compound-glycine', 'transition-high');
    assert.match(await popover.innerText(), /Search failed/);
    assert.doesNotMatch(await popover.innerText(), /No matching projects/);
    assert.equal(await page.evaluate(() => _projCache.has('compound-glycine:transition-high')), false, 'Failures are not cached');
    await page.evaluate(() => AppI18n.setLocale('ja'));
    assert.match(await popover.innerText(), /検索に失敗しました/);
    await openLookup(page, 'compound-glycine', 'transition-high');
    await popover.evaluate(element => { element.scrollTop = 20; element.dispatchEvent(new Event('scroll')); });
    assert.equal(await popover.isVisible(), true, 'The result list can scroll without dismissing itself');
    await page.locator('h1').click();
    assert.equal(await popover.isVisible(), false, 'An outside click dismisses the result');

    // Expired credentials must resume the initial lookup after real modal
    // clicks. A previous popup and focus-related scrolling must not cancel it.
    await reloadLibrary(page);
    await openLookup(page, 'compound-glycine');
    const beforeUnlock = lookups().length;
    await page.evaluate(() => sessionStorage.setItem('desi:masterPw', JSON.stringify({ pw: 'fixture-password', expiresAt: Date.now() - 1 })));
    await (await lookupButton(page, 'compound-glycine', 'transition-high')).evaluate(button => button.click());
    const password = page.locator('#modal-host [name="pw"]');
    await page.waitForFunction(() => document.activeElement === document.querySelector('#modal-host [name="pw"]'));
    assert.equal(await popover.isVisible(), false, 'The previous result stays hidden until authentication finishes');
    await password.click();
    await password.fill('fixture-password');
    await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
    assert.equal(lookups().length, beforeUnlock, 'No project lookup is sent with expired credentials');
    await page.locator('#modal-host [data-modal-ok]').click();
    await waitForLookup(page);
    assert.equal(await page.locator('#modal-host [name="pw"]').count(), 0);
    assert.equal(lookups().length, beforeUnlock + 1, 'The first click resumes its lookup after unlocking');
    assert.equal(lookups().at(-1).args._transition_id, 'transition-high');
    assert.equal(await popover.locator('[data-slug="project-high"]').count(), 1);
    assert.equal(await popover.locator('[data-slug="project-low"]').count(), 0);
    assert.equal(fixture.calls.some(call => call.name === 'search_projects_by_compound_master'), false, 'No name-based fallback is used');
    assert.deepEqual(await page.evaluate(() => AppI18n.getMissingKeys()), []);
    assert.deepEqual(fixture.unexpected, []);
    assert.deepEqual(fixture.errors, []);
  } finally { for (const gate of fixture.gates) gate.release(); await context.close(); }
}

async function seedOfflineProjects(page) {
  await page.evaluate(async ({ highName, highProjectName }) => {
    const layer = (name, ce, cv, polarity) => ({ kind: 'txt', blobId: 'unused-synthetic-blob',
      compoundMeta: { name, base: name, precursor: '7.61e1', product: '30.2', ce, cv, ...(polarity ? { polarity } : {}) } });
    const record = (id, displayName, msiSeries) => ({ id, displayName, sections: [{ id: id + '-section', msiSeries }] });
    const records = [
      record('project-high', highProjectName, { MSI_other_name: layer(highName, '6.0', 26, '+') }),
      record('project-low', 'Low condition only', { MSI_different_name: layer('Another alias', 3, 15, '+') }),
      record('project-shared', 'Shared project', {
        MSI_high: layer('Shared high', 6, 26, '+'),
        MSI_high_unknown: layer('High without polarity', 6, 26),
        MSI_low: layer('Shared low', 3, 15),
      }),
      record('project-unknown', 'Unknown polarity', { MSI_unknown: layer('Unknown alias', 6, 26) }),
      record('project-opposite', 'Opposite polarity', { MSI_same_numbers: layer('opt_Glycine', 6, 26, '-') }),
      record('project-wrong-numbers', 'Name alone cannot match', { MSI_opt_Glycine: layer('opt_Glycine', 999, 26, '+') }),
    ];
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('desi-projects');
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('projects')) request.result.createObjectStore('projects', { keyPath: 'id' }); };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    try {
      await new Promise((resolve, reject) => {
        const transaction = database.transaction('projects', 'readwrite');
        const store = transaction.objectStore('projects');
        records.forEach(record => store.put(record));
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally { database.close(); }
  }, { highName, highProjectName });
}

async function exerciseOffline(browser, origin) {
  const { context, page, fixture } = await createContext(browser, origin, 'offline');
  try {
    await seedOfflineProjects(page);
    const before = await page.evaluate(() => DesiLocalMrm.exportDocument());
    await openLookup(page, 'compound-glycine');
    await assertProjectBreakdown(page);
    let popover = page.locator('.proj-popover');
    assert.match(await popover.innerText(), /ローカル/);
    assert.equal(await popover.locator('[data-slug="project-opposite"], [data-slug="project-wrong-numbers"]').count(), 0);
    await openLookup(page, 'compound-glycine', 'transition-high');
    assert.equal(await popover.locator('[data-slug="project-low"]').count(), 0);
    assert.equal(await popover.locator('[data-project-match="unconfirmed"] [data-slug="project-shared"]').count(), 0,
      'Confirmed evidence suppresses the same project/transition unknown-polarity candidate');
    await openLookup(page, 'compound-glycine', 'transition-low');
    assert.equal(await popover.locator('[data-slug="project-high"]').count(), 0);
    assert.equal(await popover.locator('[data-project-match="unconfirmed"] [data-slug="project-shared"]').count(), 1);
    await page.evaluate(() => AppI18n.setLocale('en'));
    assert.match(await popover.innerText(), /Local/);
    await openLookup(page, 'compound-partial');
    assert.match(await popover.innerText(), /MRM conditions searched: 1\. Conditions skipped for missing numeric values: 1\./);
    await openLookup(page, 'compound-incomplete');
    assert.match(await popover.innerText(), /Enter all four values/);
    await openLookup(page, 'compound-empty');
    assert.match(await popover.innerText(), /No MRM conditions are registered/);
    assert.deepEqual(await page.evaluate(() => DesiLocalMrm.exportDocument()), before, 'Lookup does not mutate the MRM library or usage history');
    assert.deepEqual(await page.evaluate(() => AppI18n.getMissingKeys()), []);
    assert.deepEqual(fixture.calls, [], 'Offline lookup never contacts the cloud');
    assert.deepEqual(fixture.unexpected, []);
    assert.deepEqual(fixture.errors, []);
  } finally { await context.close(); }
}

async function main() {
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const file = path.resolve(root, '.' + (pathname === '/' ? '/mrm.html' : pathname));
    if (!file.startsWith(root + path.sep)) { response.writeHead(403); response.end(); return; }
    try {
      response.setHeader('Content-Type', ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript',
        '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream');
      response.end(fs.readFileSync(file));
    } catch (_) { response.writeHead(404); response.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
    const origin = 'http://127.0.0.1:' + server.address().port;
    await exerciseOnline(browser, origin);
    await exerciseOffline(browser, origin);
    console.log('MRM project lookup browser regression: PASS (numeric scopes, polarity buckets, escaping, translations, cache lifecycle, async races, real offline IndexedDB)');
  } finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
