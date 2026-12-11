'use strict';
// Explicit isolated follow-up: warm a synthetic read, expire its exact session
// administratively, then verify denial. Never reads a privileged server key.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const ref='vpxctpsepiiztljgacgo',phase=process.argv[2];
if(process.env.CLOUD_STAGING_CONFIRM!==ref||!['warm','expired','after-purge'].includes(phase))throw Error('Isolated staging phase required');
const config=JSON.parse(fs.readFileSync(process.env.CLOUD_STAGING_CONFIG,'utf8'));
if(config.baseUrl!==`https://${ref}.supabase.co`)throw Error('Wrong staging origin');
const record=path.resolve(process.env.CLOUD_STAGING_SECURITY_RECORD||'');
if(!process.env.CLOUD_STAGING_SECURITY_RECORD||record.startsWith(path.resolve(__dirname,'..')+path.sep))throw Error('Private evidence file outside repository required');
const headers={apikey:config.anonKey,Authorization:'Bearer '+config.anonKey};
async function main(){
 let saved;
 if(phase==='warm'){
  const projectId=process.env.CLOUD_STAGING_PROJECT_ID;
  if(!/^[0-9a-f-]{36}$/.test(projectId||''))throw Error('Synthetic project ID required');
  const rpc=async(name)=>{const r=await fetch(config.baseUrl+'/rest/v1/rpc/'+name,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({_master_pw:config.masterPassword,_id:projectId})});assert.equal(r.status,200);return r.json();};
  const p=await rpc('get_cloud_project_v1');assert.match(p.display_name,/^SYNTHETIC PR295 /);
  const s=await rpc('request_cloud_read_session_v1');saved={projectId,path:p.asset_paths[0],revision:p.revision,token:s.token};
  // Refuse to overwrite a previous evidence token; reuse it for later phases.
  fs.writeFileSync(record,JSON.stringify(saved),{mode:0o600,flag:'wx'});
 }else saved=JSON.parse(fs.readFileSync(record,'utf8'));
 const h={...headers,'x-cloud-token':saved.token,'x-cloud-project':saved.projectId,'x-cloud-path':saved.path,'x-cloud-revision':String(saved.revision)};
 const r=await fetch(config.baseUrl+'/functions/v1/cloud-originals-v1/read',{method:'POST',headers:h});const body=await r.text();
 assert.match(r.headers.get('cache-control'),/no-store/);
 if(phase==='warm'){assert.equal(r.status,200);assert.equal(body,'synthetic isolated live original');}
 else{assert.equal(r.status,403);assert.ok(!body.includes('synthetic isolated live original'));}
 if(phase==='after-purge'){
  for(const endpoint of ['authenticated','public']){
   const direct=await fetch(config.baseUrl+'/storage/v1/object/'+endpoint+'/cloud-originals-v1/'+saved.path,{headers,cache:'no-store'});
   assert.ok([400,401,403,404].includes(direct.status),'Previously warmed '+endpoint+' URL must deny, observed '+direct.status);
   assert.ok(!(await direct.text()).includes('synthetic isolated live original'));
  }
 }
 console.log(JSON.stringify({phase,result:'passed',gatewayStatus:r.status,tokenHash:createHash('sha256').update(saved.token).digest('hex')}));
}
main().catch(e=>{console.error(e.code||e.name,e.message);process.exitCode=1;});
