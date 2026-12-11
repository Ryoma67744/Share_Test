import { tmpdir } from 'node:os';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, projectPassword } from './config.js';
import {
  listProjectCatalog, getReadToken, getProjectDoc, getAiProjectDoc, listRois,
  listMrmLibrary, getExpTemplate, searchProjectsByCompound,
} from './supabase.js';
import {
  buildMsiGrid, createMsiSourceGeometry, msiSourceReference, roiContainsSourcePoint, extractRoiValues, stats, pointInPolygon, resolveRoiGeometryForSource,
} from './msi.js';
import { newRowCache, loadRowsForDef } from './rows.js';
import { buildExp } from './exp.js';

// =============================================================================
// Read-only tools exposed to the AI. Every tool here READS ONLY — none of them
// import or call a write path. See supabase.js for the read-only guarantee.
// =============================================================================

const lc = (v) => String(v == null ? '' : v).toLowerCase();
const matchStr = (query, value) => (query == null || query === '') ? true : lc(value).includes(lc(query));
const safeFile = (v) => String(v || '').replace(/[^\w.\-]+/g, '_').slice(0, 80);
// Normalise a compound name for drift-tolerant matching: lowercase + drop every
// non-alphanumeric char (absorbs case / separators / polarity like POS_ or _NEG,
// while keeping distinct compounds distinct — pgd2 stays != pge2).
const normName = (v) => String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]+/g, '');

// A layer's "max intensity". rawTrueMax (the measured true maximum) is
// authoritative, but layers registered before that field existed don't carry it;
// for those we fall back to the bake ceiling rawRange[1] and flag the result as
// estimated (under the default robust bake that ceiling is the 99.5th percentile,
// so it is LOWER than the real maximum — reporting it as exact would be a lie).
//
// This connector used to return rawTrueMax raw, with no fallback, while the
// viewer's tables fell back to rawRange[1]. The same compound therefore reported
// a number in the app and "unknown" here. Mirrors msiMaxIntensity in
// viewer/index.html — **do not change one without the other.**
function msiMaxIntensity(def) {
  if(def&&def.quantVersion==='msi-source-rows-v1'&&Number.isFinite(def.rawTrueMax))
    return {value:def.rawTrueMax,estimated:false};
  return {value:null,estimated:false};
}

function compoundInfo(key, def) {
  const meta = (def && def.compoundMeta) || {};
  const max = msiMaxIntensity(def);
  return {
    key,
    name: meta.name || meta.base || String(key).replace(/^MSI_/, ''),
    precursor: meta.precursor != null ? meta.precursor : null,
    product: meta.product != null ? meta.product : null,
    rawMean: (def && def.quantVersion==='msi-source-rows-v1' && Number.isFinite(def.rawMean)) ? def.rawMean : null,
    // rawTrueMax stays raw (null when genuinely absent) so callers that need the
    // measured value can still tell it apart from a derived one. maxIntensity is
    // the number the app's tables show; maxIsEstimated says whether it came from
    // the fallback.
    rawTrueMax: (def && def.quantVersion==='msi-source-rows-v1' && Number.isFinite(def.rawTrueMax)) ? def.rawTrueMax : null,
    rawRange: (def && Array.isArray(def.rawRange)) ? def.rawRange : null,
    maxIntensity: max.value,
    maxIsEstimated: max.estimated,
  };
}

async function findCatalogEntry(slug) {
  const cat = await listProjectCatalog();
  const e = cat.find((p) => p.slug === slug);
  if (!e) throw new Error('project not found: ' + slug);
  return e;
}

// Load doc + ROIs for a project (read-only). Throws a clear error if a private
// project has no local password configured.
function decodeConnectorRoiPolygon(payload) {
  if(Array.isArray(payload))return {poly:payload,geometry:null};
  if(payload&&payload.version==='msi-roi-polygon-v1'&&Array.isArray(payload.vertices)
      &&payload.geometry&&typeof payload.geometry==='object')
    return {poly:payload.vertices,geometry:payload.geometry};
  return {poly:payload&&Array.isArray(payload.vertices)?payload.vertices:[],
    geometry:{version:'msi-unresolved-v1',reason:'unsupported-roi-envelope'},originalPayload:payload};
}
async function loadProject(slug) {
  const entry = await findCatalogEntry(slug);
  if (config.aiReadOnly && !entry.is_public) throw new Error('project not available');
  const tok = config.aiReadOnly ? null : await getReadToken(slug, entry.is_public);
  if (!tok && !config.aiReadOnly) {
    throw new Error(
      "project '" + slug + "' is private and no password is configured for it. " +
      'Set OWNER_ADMIN_PASSWORD or PROJECT_PW__' + slug + ' in .env. ' +
      'Only public projects are readable without a password.'
    );
  }
  const doc = config.aiReadOnly ? await getAiProjectDoc(slug) : await getProjectDoc(tok.token);
  if (!doc || (config.aiReadOnly && doc.is_public !== true)) throw new Error('project not available');
  const docMeta = doc.meta || {};
  const projectMeta = docMeta.project_meta || {};
  const memo = projectMeta.memo || {};
  const sections = [];
  for (const s of (doc.sections || [])) {
    const sp = s.storage_paths || {};
    const msiSeries = sp.msiSeries || {};
    let rois = [];
    try {
      const rows = config.aiReadOnly ? s.ai_rois : await listRois(tok.token, s.id);
      if (config.aiReadOnly && !Array.isArray(rows)) throw new Error('ROI snapshot missing');
      rois = (rows || []).map((r) => Object.assign({name:r.name||r.color_key,colorKey:r.color_key},decodeConnectorRoiPolygon(r.poly_msi)));
    } catch (e) { if (config.aiReadOnly) throw e; /* legacy: skip a section we can't read ROIs for */ }
    sections.push({
      id: s.id,
      name: s.display_name || ('Section ' + (s.ordinal != null ? s.ordinal : '')),
      ordinal: s.ordinal != null ? s.ordinal : 0,
      msiSeries,
      meta: s.meta || {},
      rois,
    });
  }
  return {
    slug, displayName: docMeta.display_name || entry.display_name || slug,
    isPublic: entry.is_public, memo, token: tok?.token, sections,
    revision: doc.publish_revision ?? null, updatedAt: doc.updated_at ?? entry.updated_at ?? null,
  };
}

// ---- Tool: list_projects -------------------------------------------------
export async function listProjects() {
  const cat = await listProjectCatalog();
  return {
    projects: cat.filter(p => !(config.publicOnly || config.aiReadOnly) || p.is_public === true).map((p) => ({
      slug: p.slug,
      name: p.display_name,
      is_public: p.is_public,
      updated_at: p.updated_at,
      readable: p.is_public || !!projectPassword(p.slug),
    })),
    note: 'Public projects are readable without a password. Private ones need OWNER_ADMIN_PASSWORD or PROJECT_PW__<slug> in the local .env.',
  };
}

// ---- Tool: get_project (summary; no blob parsing) ------------------------
export async function getProject(slug) {
  const p = await loadProject(slug);
  return {
    slug: p.slug,
    name: p.displayName,
    is_public: p.isPublic,
    memo: p.memo,
    revision: p.revision, updated_at: p.updatedAt,
    sections: p.sections.map((s) => ({
      id: s.id,
      name: s.name,
      ordinal: s.ordinal,
      compounds: Object.entries(s.msiSeries).map(([k, def]) => compoundInfo(k, def)),
      rois: s.rois.map((r) => ({ name: r.name, colorKey: r.colorKey, vertices: (r.poly || []).length })),
    })),
  };
}

// ---- Tool: list_compounds ------------------------------------------------
export async function listCompounds(slug) {
  const p = await loadProject(slug);
  const out = [];
  for (const s of p.sections) {
    for (const [k, def] of Object.entries(s.msiSeries)) {
      out.push(Object.assign({ section: s.name }, compoundInfo(k, def)));
    }
  }
  return { slug: p.slug, compounds: out };
}

// ---- Tool: get_roi_stats (raw-value statistics inside ROIs) --------------
// Each (section, compound) pair costs one real read — a file download for
// xlsx/txt, a column read for parquet. A TIMS project has 1390 compounds × 4
// sections, so an unfiltered call would be 5560 reads. Bound the work and SAY
// what was left out: silently returning the first 25 would read as "that's all
// there is".
const ROI_STATS_MAX_PAIRS = 25;

export async function getRoiStats(slug, opts = {}) {
  const { section, roi, compound } = opts;
  const limit = Number.isFinite(opts.max_compounds)
    ? Math.max(1, Math.floor(opts.max_compounds)) : ROI_STATS_MAX_PAIRS;
  const p = await loadProject(slug);
  // Two-tier: bytes per file, parsed rows per compound. Keying by file alone
  // used to hand every compound in a multi-compound file the first one's
  // numbers — see rows.js.
  const cache = newRowCache();
  const results = [];
  const sections = p.sections.filter((s) => !section || matchStr(section, s.name) || String(section) === String(s.id));

  // Plan the whole job first so the caller can be told the true total.
  const plan = [];
  for (const s of sections) {
    const compEntries = Object.entries(s.msiSeries).filter(([k, def]) =>
      !compound || matchStr(compound, k) || matchStr(compound, compoundInfo(k, def).name));
    const roiList = s.rois.filter((r) => matchStr(roi, r.name));
    if (!compEntries.length || !roiList.length) continue;
    for (const [k, def] of compEntries) plan.push({ s, k, def, roiList });
  }
  const todo = plan.slice(0, limit);

  for (const { s, k, def, roiList } of todo) {
    let rows;
    try { rows = await loadRowsForDef(def, cache); }
    catch (e) { results.push({ section: s.name, compound: compoundInfo(k, def).name, error: String(e.message || e) }); continue; }
    const grid = createMsiSourceGeometry(rows,def);
    for (const r of roiList) {
      let vals;
      try {
        if(r.geometry&&r.geometry.version==='msi-unresolved-v1')throw new Error('ROI geometry is unresolved');
        if(!r.geometry&&new Set(Object.values(s.msiSeries).map(msiSourceReference)).size>1)
          throw new Error('Legacy ROI source is ambiguous; original polygon was preserved');
        vals=extractRoiValues(rows,r.poly,grid,r.geometry,def,s);
      } catch(e) {results.push({section:s.name,roi:r.name,compound_key:k,error:String(e.message||e)});continue;}
      results.push({
        section: s.name,
        roi: r.name,
        compound: compoundInfo(k, def).name,
        compound_key: k,
        stats: stats(vals),
      });
    }
  }
  if (!results.length) {
    return { slug: p.slug, results: [], note: 'No matching section/ROI/compound. Call get_project to see available names.' };
  }
  if (plan.length > todo.length) {
    return {
      slug: p.slug,
      results,
      truncated: true,
      computed_pairs: todo.length,
      matching_pairs: plan.length,
      note: 'Only the first ' + todo.length + ' of ' + plan.length +
        ' matching (section, compound) pairs were computed — each one is a separate read. ' +
        'Narrow with `compound` / `section`, or raise `max_compounds`.',
    };
  }
  return { slug: p.slug, results };
}

// `compound` is a SUBSTRING match, so several layers can match one query. An
// EXACT name/key match wins; otherwise the caller has to disambiguate. Returning
// candidates[0] would be the same class of bug rows.js fixes: a plausible number
// for the wrong compound, with nothing to signal it. With 1390 non-target
// compounds, "PC" matches hundreds and the first is not an answer.
// Exported so selftest.js can exercise it without the network.
export function narrowCompoundCandidates(candidates, compound) {
  if (candidates.length <= 1) return candidates;
  const want = normName(compound);
  const exact = candidates.filter((c) => normName(c.key || c.k) === want || normName(c.name) === want);
  return exact.length ? exact : candidates;
}

// ---- Tool: get_matrix (raw {x,y,value}; kept out of the conversation) ----
export async function getMatrix(slug, opts = {}) {
  const { compound, section, roi } = opts;
  if (!compound) throw new Error('`compound` is required for get_matrix');
  const cap = Number.isFinite(opts.max_rows) ? Math.max(1, opts.max_rows) : 50000;
  const step = (Number.isFinite(opts.downsample) && opts.downsample > 1) ? Math.floor(opts.downsample) : 1;
  const toFile = !config.aiReadOnly && !!opts.to_file;

  const p = await loadProject(slug);
  const candidates = [];
  for (const s of p.sections) {
    if (section && !(matchStr(section, s.name) || String(section) === String(s.id))) continue;
    for (const [k, def] of Object.entries(s.msiSeries)) {
      const name = compoundInfo(k, def).name;
      if (matchStr(compound, k) || matchStr(compound, name)) candidates.push({ s, k, def, name });
    }
  }
  if (!candidates.length) throw new Error('no matching compound' + (section ? '/section' : '') + '. Call get_project to see names.');

  const chosen = narrowCompoundCandidates(candidates, compound);
  if (chosen.length > 1) {
    const OPTION_CAP = 50;   // this list goes into the conversation; keep it readable
    return {
      note: (section
        ? 'Several compounds match `compound` in this section; pass an exact name.'
        : 'Several sections/compounds match; specify `section` and/or an exact compound name.') +
        (chosen.length > OPTION_CAP ? ' Showing the first ' + OPTION_CAP + ' of ' + chosen.length + '.' : ''),
      matching: chosen.length,
      options: chosen.slice(0, OPTION_CAP).map((c) => ({
        section: c.s.name, compound: compoundInfo(c.k, c.def).name, compound_key: c.k,
      })),
    };
  }

  const { s, k, def } = chosen[0];
  // Same loader as getRoiStats, so both tools see identical rows for a given
  // compound (and both gain the parquet path for free).
  let rows = await loadRowsForDef(def, newRowCache());
  let roiName = null;
  if (roi) {
    const r = s.rois.find((rr) => matchStr(roi, rr.name));
    if (!r) throw new Error("ROI '" + roi + "' not found in section '" + s.name + "'");
    roiName = r.name;
    if(r.geometry&&r.geometry.version==='msi-unresolved-v1')throw new Error('ROI geometry is unresolved');
    const geometry=createMsiSourceGeometry(rows,def);
    const resolvedRoi=resolveRoiGeometryForSource(r.geometry,geometry,s,def);
    if(!r.geometry&&new Set(Object.values(s.msiSeries).map(msiSourceReference)).size>1)
      throw new Error('Legacy ROI source is ambiguous; original polygon was preserved');
    rows=rows.filter(row=>{
      const inside=roiContainsSourcePoint(r.poly,resolvedRoi,geometry,row.x,row.y);
      if(inside===null)throw new Error('ROI source geometry cannot be resolved');
      return inside;
    });
  }

  const total = rows.length;
  let selected = step > 1 ? rows.filter((_, i) => i % step === 0) : rows;
  const meta = {
    slug: p.slug, revision: p.revision, updated_at: p.updatedAt, section: s.name, compound: compoundInfo(k, def).name, compound_key: k,
    roi: roiName, total_rows: total, downsample: step,
  };

  const cellText=(cell,value)=>{
    const text=cell?(cell.token==null?'':String(cell.token)):(Number.isFinite(value)?String(value):'');
    return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;
  };
  const csvRow=r=>[cellText(r.sourceCells&&r.sourceCells.x,r.x),cellText(r.sourceCells&&r.sourceCells.y,r.y),cellText(r.sourceCells&&r.sourceCells.v,r.v)].join(',');
  const rowMetadata=items=>items.map((r,i)=>({rowId:r.rowId==null?i:r.rowId,
    cells:r.sourceCells?Object.fromEntries(Object.entries(r.sourceCells).map(([key,cell])=>[key,{type:cell.type,sourceType:cell.sourceType,status:cell.status,token:cell.token,formula:cell.formula,errorCode:cell.errorCode}])):null}));
  if (toFile) {
    const fname = 'desi_' + safeFile(slug) + '_' + safeFile(meta.compound) + '_' + safeFile(s.name) + (roiName ? ('_' + safeFile(roiName)) : '') + '.csv';
    const fpath = join(tmpdir(), fname);
    writeFileSync(fpath, 'x,y,value\n' + selected.map(csvRow).join('\n') + '\n');
    const metadataPath=fpath+'.metadata.json';
    writeFileSync(metadataPath,JSON.stringify({version:'msi-source-cells-v1',rows:rowMetadata(selected)},null,2)+'\n');
    return Object.assign(meta, {
      cell_metadata_path:metadataPath,
      written_rows: selected.length,
      file_path: fpath,
      note: 'Full CSV written to file_path (kept OUT of the conversation). Load it with your code/analysis tool.',
    });
  }

  const capped = selected.length > cap;
  const returned = selected.slice(0, cap);
  const csv = 'x,y,value\n' + returned.map(csvRow).join('\n') + '\n';
  return Object.assign(meta, {
    returned_rows: returned.length,
    capped,
    note: capped
      ? ('Output capped at ' + cap + ' rows. Narrow with `roi`, raise `downsample`, increase `max_rows`, or pass `to_file:true` to write the full CSV to disk. Analyze the CSV with your code tool.')
      : 'Full data returned. Analyze the CSV with your code tool.',
    csv,
    cell_metadata:{version:'msi-source-cells-v1',rows:rowMetadata(returned)},
  });
}

// The library is split into two shelves (see supabase/mrm_library.sql):
// 'main' = 検証済みライブラリ (usable as-is) and 'archive' = 使用実績アーカイブ
// (measured before but never optimised). Rows written before the shelf column
// existed are backfilled to 'main', so a missing value means main.
function shelfOf(c) { return (c && c.shelf === 'archive') ? 'archive' : 'main'; }

// ---- Tool: search_mrm (registered MRM library, read-only) ----------------
// Reads the lab-wide MRM registry (mrm_compounds / mrm_transitions) via the
// read-pw-gated RO RPC — a DIFFERENT data model from the DESI/MSI project
// functions above. Optional case-insensitive filters: q (name or tag), tag,
// polarity. Returns compact compounds with their transitions (incl CE/CV) and
// a usage summary, for measurement-history-aware panel design.
//
// Archived (unvalidated) compounds are EXCLUDED by default: their CE/CV was
// never optimised, so recommending them as if they were validated would put bad
// values on the instrument. Pass include_unvalidated:true to see them; every
// row then carries check_level + shelf so they can be told apart.
export async function searchMrm(opts = {}) {
  const { q, tag, polarity } = opts;
  const includeUnvalidated = opts.include_unvalidated === true;
  const lib = await listMrmLibrary();
  const rows = Array.isArray(lib) ? lib : [];
  const out = [];
  let archivedHidden = 0;
  for (const c of rows) {
    const tags = Array.isArray(c.tags) ? c.tags : [];
    if (q && !(matchStr(q, c.name) || tags.some((t) => matchStr(q, t)))) continue;
    if (tag && !tags.some((t) => matchStr(tag, t))) continue;
    if (polarity && !matchStr(polarity, c.polarity)) continue;
    if (shelfOf(c) === 'archive' && !includeUnvalidated) { archivedHidden++; continue; }
    out.push(compactMrm(c));
  }
  const notes = [];
  if (!out.length) {
    notes.push('No registered MRM matched. Drop filters, or call search_mrm with no arguments to list the whole library.');
  }
  if (archivedHidden) {
    notes.push(archivedHidden + ' compound(s) matched but are in the 使用実績アーカイブ shelf '
      + '(measured before, CE/CV never optimised) and were excluded. '
      + 'Pass include_unvalidated:true to include them — they must not be presented as ready to use.');
  }
  return {
    count: out.length,
    filters: {
      q: q || null, tag: tag || null, polarity: polarity || null,
      include_unvalidated: includeUnvalidated,
    },
    archived_excluded: archivedHidden,
    compounds: out,
    note: notes.length ? notes.join(' ') : undefined,
  };
}

function compactMrm(c) {
  const trans = Array.isArray(c.transitions) ? c.transitions : [];
  const projects = new Set();
  const sampleTypes = new Set();
  let nUsages = 0;
  for (const t of trans) {
    for (const u of (Array.isArray(t.usages) ? t.usages : [])) {
      nUsages++;
      if (u.project_name) projects.add(u.project_name);
      for (const s of (Array.isArray(u.sample_types) ? u.sample_types : [])) sampleTypes.add(s);
    }
  }
  return {
    serial_no: c.serial_no != null ? c.serial_no : null,
    name: c.name,
    tags: Array.isArray(c.tags) ? c.tags : [],
    polarity: c.polarity != null ? c.polarity : null,
    note: c.note || null,
    // Validation state travels with every row. These used to be dropped here,
    // which made an unvalidated MRM indistinguishable from a validated one.
    shelf: shelfOf(c),
    check_level: c.check_level || 'unchecked',
    validated: shelfOf(c) === 'main',
    transitions: trans.map((t) => ({
      precursor: t.precursor != null ? t.precursor : null,
      product: t.product != null ? t.product : null,
      ce: t.ce != null ? t.ce : null,
      cv: t.cv != null ? t.cv : null,
      role: t.role || null,
      is_recommended: !!t.is_recommended,
      intensity_note: t.intensity_note || null,
    })),
    usage: { n: nUsages, projects: [...projects], sample_types: [...sampleTypes] },
  };
}

// Pick the transition to export for a compound: recommended > quant (定量) > first.
function pickTransition(c) {
  const trans = Array.isArray(c.transitions) ? c.transitions : [];
  if (!trans.length) return null;
  const rec = trans.find((t) => t.is_recommended);
  if (rec) return { tr: rec, reason: 'recommended' };
  const quant = trans.find((t) => String(t.role || '').includes('定量'));
  if (quant) return { tr: quant, reason: 'quant(定量)' };
  return { tr: trans[0], reason: trans.length > 1 ? 'first-of-many' : 'only' };
}

// ---- Tool: build_exp (assemble a MassLynx .exp from registered MRMs) ------
// names: ordered array of compound names. Resolves each to its export
// transition from the registry, fetches the fixed template, and runs the SAME
// buildExp the app uses → byte-identical .exp. CE/CV come from the DB, never
// guessed. Unregistered names are reported in `missing`, never fabricated.
export async function buildExpForNames(opts = {}) {
  const names = Array.isArray(opts.names) ? opts.names : [];
  if (!names.length) throw new Error('`names` (array of compound names) is required for build_exp');
  const lib = await listMrmLibrary();
  const byName = new Map();
  const byLower = new Map();
  for (const c of (Array.isArray(lib) ? lib : [])) {
    byName.set(c.name, c);
    byLower.set(String(c.name).toLowerCase(), c);
  }
  const rows = [];
  const channels = [];
  const missing = [];
  const ambiguous = [];
  const unvalidated = [];
  for (const raw of names) {
    const nm = String(raw == null ? '' : raw).trim();
    const c = byName.get(nm) || byLower.get(nm.toLowerCase());
    if (!c) { missing.push(nm); continue; }
    // Only the validated shelf may reach an instrument file. Report the archived
    // ones separately from `missing` — reported as "not found" they look like a
    // lookup failure, which invites inventing a substitute.
    if (shelfOf(c) === 'archive') { unvalidated.push(c.name); continue; }
    const pick = pickTransition(c);
    if (!pick) { missing.push(nm + ' (no transition registered)'); continue; }
    const t = pick.tr;
    rows.push({ name: c.name, precursor: t.precursor, product: t.product, ce: t.ce, cv: t.cv });
    channels.push({
      name: c.name, precursor: t.precursor, product: t.product, ce: t.ce, cv: t.cv,
      role: t.role || null, is_recommended: !!t.is_recommended, chosen: pick.reason,
    });
    if (pick.reason === 'first-of-many') ambiguous.push(c.name);
  }
  // Same wording in both early returns and the success note, so the reason a
  // name was skipped never depends on which branch was taken.
  const unvalidatedNote = unvalidated.length
    ? (unvalidated.length + ' name(s) ARE registered but sit in the 使用実績アーカイブ shelf '
      + '(measured before, CE/CV never optimised) and were excluded from the .exp (see `unvalidated`). '
      + 'They are not missing and must not be substituted or their CE/CV guessed. '
      + 'To use one, it has to be validated and promoted to 検証済みライブラリ in the MRM management screen. ')
    : '';
  if (!rows.length) {
    return { exp_text: null, count: 0, channels, missing, ambiguous, unvalidated,
      error: 'No requested compound resolved to a validated registered MRM; nothing to export. ' + unvalidatedNote };
  }
  const template = await getExpTemplate();
  if (!template || !String(template).trim()) {
    return { exp_text: null, count: rows.length, channels, missing, ambiguous, unvalidated,
      error: 'No .exp template saved on the server. Save one in the app (「テンプレ設定」) first.' };
  }
  let exp_text;
  try { exp_text = buildExp(template, rows); }
  catch (e) { throw new Error('.exp build failed: ' + (e.message || e)); }
  return {
    exp_text,
    count: rows.length,
    channels,
    missing,
    ambiguous,
    unvalidated,
    note: 'CE/CV are taken from the registered DB values (not estimated), from the 検証済みライブラリ shelf only. '
      + (missing.length ? (missing.length + ' name(s) were not in the registry and were excluded (see `missing`). ') : '')
      + unvalidatedNote
      + (ambiguous.length ? (ambiguous.length + ' compound(s) had multiple transitions with no recommended/quant flag; the first was used (see `ambiguous`).') : ''),
  };
}

// ---- Tool: find_projects_by_compound (reverse: compound name -> projects) --
// Answers "which projects measured compound X?" over the ALWAYS-persisted
// per-project compound list (sections.storage_paths.msiSeries[*].compoundMeta),
// via the read-pw-gated reverse RPC. Name matching is drift-tolerant
// (normalised: case/separators/polarity absorbed; pgd2 stays != pge2) and is
// widened with serial_no aliases from the registered library (so a search for
// "Acetylcholine" also catches "POS_Acetylcholine" layers). Private projects
// are included unless PUBLIC_ONLY is on (config.publicOnly). Returns only
// slug / display_name / is_public / matched_compounds — nothing sensitive.
export async function findProjectsByCompound(opts = {}) {
  const query = String(opts.compound == null ? '' : opts.compound).trim();
  if (!query) throw new Error('`compound` (a molecule/compound name) is required for find_projects_by_compound');
  // Respect the hosted safety valve: PUBLIC_ONLY forces public-only.
  const includePrivate = (config.publicOnly || config.aiReadOnly) ? false : (opts.include_private !== false);

  // Widen the search with name-drift aliases: any registered compound whose
  // name normalises-matches the query contributes its serial_no siblings' names
  // (e.g. GABA / POS_GABA share a serial_no). Best-effort — if the library
  // isn't readable, fall back to the raw query alone.
  const searchTerms = new Set([query]);
  let aliasNote = null;
  try {
    const lib = await listMrmLibrary();
    const rows = Array.isArray(lib) ? lib : [];
    const qn = normName(query);
    const serials = new Set();
    for (const c of rows) {
      const cn = normName(c.name);
      if (cn && (cn.includes(qn) || qn.includes(cn))) {
        searchTerms.add(c.name);
        if (c.serial_no != null) serials.add(c.serial_no);
      }
    }
    if (serials.size) {
      for (const c of rows) {
        if (c.serial_no != null && serials.has(c.serial_no)) searchTerms.add(c.name);
      }
    }
  } catch (e) {
    aliasNote = 'serial_no alias widening skipped (registered library not readable: ' + ((e && e.message) || e) + ')';
  }

  // Reverse-search each term and merge by project slug.
  const bySlug = new Map();
  for (const term of searchTerms) {
    const found = await searchProjectsByCompound(term, includePrivate);
    for (const r of (Array.isArray(found) ? found : [])) {
      if ((config.publicOnly || config.aiReadOnly) && r.is_public !== true) continue;
      const cur = bySlug.get(r.slug)
        || { slug: r.slug, display_name: r.display_name, is_public: !!r.is_public, matched: new Set() };
      for (const cn of (Array.isArray(r.compounds) ? r.compounds : [])) cur.matched.add(cn);
      bySlug.set(r.slug, cur);
    }
  }

  const projects = [...bySlug.values()]
    .map((p) => ({
      slug: p.slug,
      display_name: p.display_name,
      is_public: p.is_public,
      matched_compounds: [...p.matched].sort(),
    }))
    .sort((a, b) => String(a.display_name).localeCompare(String(b.display_name)));

  return {
    query,
    include_private: includePrivate,
    search_terms: [...searchTerms],
    count: projects.length,
    projects,
    note: (aliasNote ? aliasNote + '. ' : '')
      + (projects.length ? '' : 'No project measured a compound matching this name. Matching normalises case/separators/polarity (e.g. NEG/POS); try the base name.'),
  };
}
