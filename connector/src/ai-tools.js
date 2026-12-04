// Hosted allowlist: no build_exp, arbitrary RPC, filesystem, URL, or write tools.
const string = (maxLength = 256) => ({type:'string', minLength:1, maxLength});
const integer = (minimum, maximum) => ({type:'integer', minimum, maximum});
const paging = { offset:integer(0,1000000), limit:integer(1,200) };
const slug = string();
const page = (rows, args) => {
  const offset = args.offset ?? 0, limit = args.limit ?? 50;
  const data = rows.slice(offset, offset + limit);
  return {total:rows.length, offset, returned:data.length,
    next_offset:offset + data.length < rows.length ? offset + data.length : null, items:data};
};
function tool(name, description, properties, required, run) {
  return { definition:{name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
    annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}}, run };
}
export function registry(core, enableMrm = false) {
  const entries = [
    tool('list_projects','List authorized public projects; paginate results.',paging,[],
      async a => page((await core.listProjects()).projects,a)),
    tool('get_project','Project summary with exact section IDs, ROI names and counts. Use list_compounds for all compounds.',
      {slug},['slug'],async a => {const p=await core.getProject(a.slug);
        return {...p,sections:p.sections.map(({compounds,...s})=>({...s,compound_count:compounds.length}))};}),
    tool('list_compounds','List project compounds and transitions, paginated. No inferred conditions.',
      {slug,section:string(),...paging},['slug'],async a => {
        const p=await core.listCompounds(a.slug);
        return {slug:a.slug,...page(p.compounds.filter(c=>!a.section||c.section===a.section),a)};}),
    tool('find_projects_by_compound','Find authorized public projects measuring a compound; names may match partially.',
      {compound:string(),...paging},['compound'],async a => {
        const p=await core.findProjectsByCompound({compound:a.compound,include_private:false});
        return {query:p.query,search_terms:p.search_terms,note:p.note,...page(p.projects,a)};}),
    tool('get_roi_stats','Raw ROI intensity statistics. At most 25 section/compound pairs; respect truncation and error flags.',
      {slug,section:string(),roi:string(),compound:string(),max_compounds:integer(1,25)},['slug'],
      a=>core.getRoiStats(a.slug,a)),
    tool('get_matrix','Single compound/section raw x,y,value. Bounded response; capped/downsampled data are not full data.',
      {slug,compound:string(),section:string(),roi:string(),max_rows:integer(1,2000),downsample:integer(1,1000)},
      ['slug','compound','section'],a=>core.getMatrix(a.slug,{...a,max_rows:a.max_rows??500,to_file:false})),
  ];
  if(enableMrm) entries.push(tool('search_mrm','Read validated MRM library conditions. Optional archive results are unvalidated. Usage history and free-text notes are excluded.',
    {q:string(),tag:string(),polarity:string(),include_unvalidated:{type:'boolean'},...paging},[],
    async a=>{const r=await core.searchMrm(a);return {archived_excluded:r.archived_excluded,
      ...page(r.compounds.map(c=>({serial_no:c.serial_no,name:c.name,polarity:c.polarity,shelf:c.shelf,
        check_level:c.check_level,validated:c.validated,transitions:c.transitions.map(t=>({
          precursor:t.precursor,product:t.product,ce:t.ce,cv:t.cv,role:t.role,is_recommended:t.is_recommended
        }))})),a)};}));
  return new Map(entries.map(e=>[e.definition.name,e]));
}
export function validateArgs(schema, args) {
  if (!args || typeof args!=='object'||Array.isArray(args)) throw new Error('invalid arguments');
  for(const key of schema.required) if(!Object.hasOwn(args,key)) throw new Error('missing '+key);
  for(const [key,value] of Object.entries(args)){
    if(!Object.hasOwn(schema.properties,key)) throw new Error('unexpected argument '+key);
    const s=schema.properties[key];
    if(s.type==='string'&&(typeof value!=='string'||value.trim().length<s.minLength||value.length>s.maxLength))
      throw new Error('invalid '+key);
    if(s.type==='integer'&&(!Number.isSafeInteger(value)||value<s.minimum||value>s.maximum)) throw new Error('invalid '+key);
    if(s.type==='boolean'&&typeof value!=='boolean') throw new Error('invalid '+key);
  }
}
export async function callReadTool(reg, name, args) {
  try{
    const entry=reg.get(name);
    if(!entry) throw new Error('tool not permitted');
    validateArgs(entry.definition.inputSchema,args);
    const result=await entry.run(args);
    const value=JSON.stringify(result);
    if(Buffer.byteLength(value)>512*1024) throw new Error('response too large; narrow the query or reduce page/row limits');
    return {content:[{type:'text',text:value}]};
  }catch(e){
    // Do not return upstream RPC errors, secrets, storage paths or raw stack traces.
    const message = /^(tool not permitted|invalid arguments|missing |unexpected argument |invalid |response too large)/.test(String(e?.message))
      ? String(e.message) : 'Read failed or data unavailable; check authorized project, filters and server configuration.';
    return {isError:true,content:[{type:'text',text:message}]};
  }
}
