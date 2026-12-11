'use strict';
// Isolated loopback preview only; deliberately excluded from web/offline builds.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const staging='https://vpxctpsepiiztljgacgo.supabase.co',root=path.resolve(__dirname,'..');
const files=['cloud-preview.html','cloud-preview.css','cloud-preview.js','project-archive.js','msi-ratio-model.js','cloud-migration-preview.js','cloud-integrity.js','cloud-document.js','cloud-scientific-restore.js','cloud-latest-candidate.js','cloud-private-client.js'];
function createPreview(config){
 if(config?.baseUrl!==staging||typeof config.anonKey!=='string'||!config.anonKey.trim())throw Error('Explicit isolated staging configuration required');
 // Allowlist only public settings, even if an operator's file also holds a password.
 const publicConfig=JSON.stringify({enableDevelopment:true,baseUrl:staging,anonKey:config.anonKey}).replace(/</g,'\\u003c');
 const resources=new Map(files.map(file=>['/'+file,{body:fs.readFileSync(path.join(root,'viewer',file)),type:file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'}]));
 resources.set('/cloud-preview-config.js',{body:'Object.defineProperty(globalThis,"CLOUD_PREVIEW_CONFIG",{value:Object.freeze('+publicConfig+'),writable:false,configurable:false});',type:'text/javascript; charset=utf-8'});
 const server=http.createServer((req,res)=>{
  const origin='http://127.0.0.1:'+server.address().port;
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src "+staging+"; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'");
  if(req.headers.host!==new URL(origin).host||(req.headers.origin&&req.headers.origin!==origin)||req.headers['sec-fetch-site']==='cross-site'){res.writeHead(403);res.end();return;}
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
  const resource=resources.get(req.url==='/'?'/cloud-preview.html':req.url);
  if(!resource){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type',resource.type);res.end(req.method==='HEAD'?undefined:resource.body);
 });
 return {server,async listen(){await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});return 'http://127.0.0.1:'+server.address().port;}};
}
module.exports={createPreview};
if(require.main===module){
 try{
  if(process.env.CLOUD_STAGING_CONFIRM!=='vpxctpsepiiztljgacgo')throw Error('Explicit isolated staging confirmation required');
  const config=JSON.parse(fs.readFileSync(process.env.CLOUD_STAGING_CONFIG,'utf8'));
  createPreview(config).listen().then(url=>console.log('Read-only staging preview: '+url)).catch(()=>{console.error('Preview could not start');process.exitCode=1;});
 }catch(_){console.error('Use CLOUD_STAGING_CONFIRM and a private CLOUD_STAGING_CONFIG file containing staging baseUrl/anonKey.');process.exitCode=1;}
}
