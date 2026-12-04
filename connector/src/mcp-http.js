#!/usr/bin/env node
import { createServer } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { authSettings, authenticate, protectedResourceMetadata } from './ai-auth.js';
import { registry, callReadTool } from './ai-tools.js';

// Separate process: cannot accidentally enable private-project/password flows.
process.env.AI_CONNECTOR_READ_ONLY = 'true';
process.env.PUBLIC_ONLY = 'true';
const {config,assertConfigured} = await import('./config.js');
const core = await import('./tools.js');
assertConfigured();
if (!config.aiReadPw || config.aiReadPw.length < 32) throw new Error('Dedicated high-entropy AI_CONNECTOR_READ_PW required');
if (config.ownerAdminPassword || Object.keys(process.env).some(k =>
    (k.startsWith('PROJECT_PW__') || /MASTER.*(PW|PASSWORD)|SERVICE_ROLE|SECRET_KEY/i.test(k)) && process.env[k]))
  throw new Error('Privileged credentials are forbidden in the hosted AI process');
if (!config.anonKey.startsWith('sb_publishable_')) throw new Error('Use the Supabase publishable key only');
const enableMrm = process.env.AI_MCP_ENABLE_MRM === 'true';
if (enableMrm && (!config.mrmReadPw || config.mrmReadPw===config.aiReadPw)) throw new Error('Separate MRM read password required');
if (!enableMrm && config.mrmReadPw) throw new Error('Remove MRM_READ_PW unless AI_MCP_ENABLE_MRM is enabled');
const settings=authSettings();
const reg=registry(core,enableMrm);
const metadata=protectedResourceMetadata(settings);
const metadataUrl=new URL('/.well-known/oauth-protected-resource/mcp',settings.resource).href;
const send=(res,status,obj,headers={})=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',...headers});res.end(JSON.stringify(obj));};
const maxConcurrent=4;
let inFlight=0;
const server=createServer(async(req,res)=>{
  try{
    const path=new URL(req.url,'http://localhost').pathname;
    if(req.method==='GET'&&path==='/healthz')return send(res,200,{ok:true,mode:'read-only'});
    if(req.method==='GET'&&(path==='/.well-known/oauth-protected-resource/mcp'||path==='/.well-known/oauth-protected-resource'))
      return send(res,200,metadata);
    if(path!=='/mcp')return send(res,404,{error:'not found'});
    if(inFlight>=maxConcurrent)return send(res,429,{error:'busy'},{'Retry-After':'5'});
    inFlight++;
    try{
      if(!await authenticate(req.headers.authorization,settings))
        return send(res,401,{error:'unauthorized'},{'WWW-Authenticate':'Bearer resource_metadata="'+metadataUrl+'", scope="'+settings.scope+'"'});
      if(req.method!=='POST')return send(res,405,{error:'stateless MCP: POST only'},{Allow:'POST'});
      if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return send(res,415,{error:'JSON required'});
      let size=0;const chunks=[];
      for await(const chunk of req){
        size+=chunk.length;
        if(size>65536){send(res,413,{error:'request too large'});return;}
        chunks.push(chunk);
      }
      let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return send(res,400,{error:'invalid JSON'});}
      if(!body||typeof body!=='object'||Array.isArray(body))return send(res,400,{error:'single JSON-RPC message required'});
      const mcp=new Server({name:'Share_Test',version:'1.0.0'},{capabilities:{tools:{}}});
      mcp.setRequestHandler(ListToolsRequestSchema,async()=>({tools:[...reg.values()].map(x=>x.definition)}));
      mcp.setRequestHandler(CallToolRequestSchema,async r=>callReadTool(reg,r.params.name,r.params.arguments??{}));
      const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
      try{await mcp.connect(transport);await transport.handleRequest(req,res,body);}
      finally{await transport.close();await mcp.close();}
    }finally{inFlight--;}
  }catch{if(!res.headersSent)send(res,500,{error:'request failed'});else if(!res.writableEnded)res.end();}
});
server.requestTimeout=60000;
server.headersTimeout=10000;
server.listen(config.port,()=>console.error('Share_Test hosted read-only MCP listening'));
