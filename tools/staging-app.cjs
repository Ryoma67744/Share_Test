'use strict';
// Serve the existing application on an isolated loopback origin with an explicit
// staging runtime config. No source rewrite, production deployment or DB setup.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {commonFiles,readLock,sha256}=require('./build.cjs');
const root=path.resolve(__dirname,'..'),staging='https://vpxctpsepiiztljgacgo.supabase.co';
function createStagingApp(config){
 if(config?.baseUrl!==staging||typeof config.anonKey!=='string'||!config.anonKey.trim())throw Error('Explicit isolated staging configuration required');
 const lock=readLock(root),resources=new Map();
 for(const file of commonFiles(root,lock)){
  const location=path.join(root,file);if(fs.lstatSync(location).isSymbolicLink()||!fs.realpathSync(location).startsWith(root+path.sep))throw Error('Invalid application resource');
  const body=fs.readFileSync(location),vendor=lock.vendor.find(x=>x.file===file);
  if(vendor&&sha256(body)!==vendor.sha256)throw Error('Vendor checksum mismatch');
  resources.set('/'+file,body);
 }
 const settings=JSON.stringify({mode:'online',cloud:{url:staging,anonKey:config.anonKey}}).replace(/</g,'\\u003c');
 resources.set('/runtime-config.js',Buffer.from('Object.defineProperty(window,"DESI_BUILD_CONFIG",{value:Object.freeze('+settings+'),writable:false,configurable:false});'));
 const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.pdf':'application/pdf'};
 const server=http.createServer((req,res)=>{
  const origin='http://127.0.0.1:'+server.address().port;
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  // The existing application uses inline scripts/styles and Blob workers. Its
  // network destination remains fixed to staging; arbitrary script hosts fail.
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; img-src 'self' data: blob: "+staging+"; connect-src 'self' "+staging+"; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'");
  if(req.headers.host!==new URL(origin).host||(req.headers.origin&&req.headers.origin!==origin)||req.headers['sec-fetch-site']==='cross-site'){res.writeHead(403);res.end();return;}
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
  // Do not decode filesystem paths. Only the build allowlist is served.
  const pathname=req.url.split('?')[0],key=pathname==='/'?'/index.html':pathname,body=resources.get(key);
  if(!body){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type',mime[path.extname(key)]||'application/octet-stream');res.end(req.method==='HEAD'?undefined:body);
 });
 return {server,async listen(port=8796){if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid port');await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});return 'http://127.0.0.1:'+server.address().port;}};
}
module.exports={createStagingApp};
if(require.main===module)try{
 if(process.env.CLOUD_STAGING_CONFIRM!=='vpxctpsepiiztljgacgo')throw Error('Staging confirmation required');
 const config=JSON.parse(fs.readFileSync(process.env.CLOUD_STAGING_CONFIG,'utf8'));
 createStagingApp(config).listen(Number(process.env.CLOUD_STAGING_APP_PORT||8796)).then(url=>console.log('Existing application on isolated staging: '+url)).catch(()=>{console.error('Staging application could not start.');process.exitCode=1;});
}catch(_){console.error('Use explicit CLOUD_STAGING_CONFIRM and private CLOUD_STAGING_CONFIG.');process.exitCode=1;}
