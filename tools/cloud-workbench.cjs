'use strict';
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const root=path.resolve(__dirname,'..'),staging='https://vpxctpsepiiztljgacgo.supabase.co';
const names=['cloud-workbench.html','cloud-workbench.js','cloud-preview.css','project-archive.js','msi-ratio-model.js',...['cloud-migration-preview','cloud-integrity','cloud-document','cloud-scientific-restore','cloud-save-preflight','cloud-pending-journal','cloud-pending-recovery','cloud-authority','cloud-pending-resolution','cloud-latest-candidate','cloud-base-store','cloud-update-provenance','cloud-update-journal','cloud-update-binding','cloud-update-workflow','cloud-private-client','cloud-initial-save'].map(x=>x+'.js')];
function createWorkbench(config){
 if(config?.baseUrl!==staging||typeof config.anonKey!=='string'||!config.anonKey.trim())throw Error('Explicit isolated staging configuration required');
 const settings=JSON.stringify({enableDevelopment:true,baseUrl:staging,anonKey:config.anonKey}).replace(/</g,'\\u003c');
 const resources=new Map(names.map(file=>['/'+file,fs.readFileSync(path.join(root,'viewer',file))]));resources.set('/project-store-safety.js',fs.readFileSync(path.join(root,'project-store-safety.js')));
 resources.set('/cloud-workbench-config.js',Buffer.from('Object.defineProperty(globalThis,"CLOUD_WORKBENCH_CONFIG",{value:Object.freeze('+settings+'),writable:false,configurable:false});'));
 const server=http.createServer((req,res)=>{
  const origin='http://127.0.0.1:'+server.address().port;
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src "+staging+"; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'");
  if(req.headers.host!==new URL(origin).host||(req.headers.origin&&req.headers.origin!==origin)||req.headers['sec-fetch-site']==='cross-site'){res.writeHead(403);res.end();return;}
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
  const pathname=req.url==='/'?'/cloud-workbench.html':req.url,body=resources.get(pathname);
  if(!body){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type',pathname.endsWith('.html')?'text/html; charset=utf-8':pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');res.end(req.method==='HEAD'?undefined:body);
 });
 return {server,async listen(port=8795){if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid port');await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});return 'http://127.0.0.1:'+server.address().port;}};
}
module.exports={createWorkbench,names};
if(require.main===module)try{
 if(process.env.CLOUD_STAGING_CONFIRM!=='vpxctpsepiiztljgacgo')throw Error('Staging confirmation required');
 const config=JSON.parse(fs.readFileSync(process.env.CLOUD_STAGING_CONFIG,'utf8'));
 createWorkbench(config).listen(Number(process.env.CLOUD_WORKBENCH_PORT||8795)).then(url=>console.log('Synthetic staging workbench: '+url)).catch(()=>{console.error('Workbench could not start. Keep the same port to recover existing browser drafts.');process.exitCode=1;});
}catch(_){console.error('Use CLOUD_STAGING_CONFIRM and a private CLOUD_STAGING_CONFIG containing staging baseUrl/anonKey.');process.exitCode=1;}
