import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authSettings,authenticate,protectedResourceMetadata} from './ai-auth.js';
import {registry,callReadTool} from './ai-tools.js';
const settings=authSettings({AI_MCP_RESOURCE:'https://mcp.example.test/mcp',
  AI_OAUTH_ISSUER:'https://auth.example.test/',AI_OAUTH_INTROSPECTION_URL:'https://auth.example.test/introspect',
  AI_OAUTH_INTROSPECTION_CLIENT_ID:'fixture',AI_OAUTH_INTROSPECTION_CLIENT_SECRET:'fixture',
  AI_OAUTH_ALLOWED_SUBJECTS:'alice'});
const token={active:true,iss:settings.issuer,aud:settings.resource,sub:'alice',exp:200,scope:settings.scope};
const mock=t=>async()=>({ok:true,json:async()=>t});
test('OAuth fails closed for missing/invalid authorization, audience, scope, issuer, expiration and subject',async()=>{
  assert.equal(await authenticate('Bearer fixture',settings,mock(token),100),true);
  assert.equal(await authenticate('',settings,mock(token),100),false);
  for(const change of [{active:false},{aud:'wrong'},{sub:'bob'},{scope:'other'},{iss:'wrong'},{exp:99},{nbf:101}]){
    assert.equal(await authenticate('Bearer fixture',settings,mock({...token,...change}),100),false);
  }
  assert.equal(await authenticate('Bearer fixture',settings,async()=>{throw Error('network')},100),false);
  assert.equal(protectedResourceMetadata(settings).resource,settings.resource);
  assert.throws(()=>authSettings({}));
});
test('allowlist rejects all mutation and arbitrary execution tools; input caps are enforced',async()=>{
  let calls=0;
  const reg=registry({getMatrix:async(_slug,o)=>{calls++;assert.equal(o.to_file,false);return {returned_rows:1};}});
  assert.equal(reg.size,6);
  for(const name of ['delete_project','delete_roi','update_roi','build_exp','execute_sql','fetch_url','search_mrm']){
    assert.equal((await callReadTool(reg,name,{})).isError,true);
  }
  for(const a of [{slug:'x',compound:'a',section:'s',max_rows:2001},{slug:'x',compound:'a',section:'s',to_file:true}]){
    assert.equal((await callReadTool(reg,'get_matrix',a)).isError,true);
  }
  assert.equal(calls,0);
  assert.equal((await callReadTool(reg,'get_matrix',{slug:'x',compound:'a',section:'s'})).isError,undefined);
  assert.equal(calls,1);
  for(const e of reg.values())assert.equal(e.definition.annotations.readOnlyHint,true);
});
test('MRM is opt-in and omits usage history and free text',async()=>{
  const reg=registry({searchMrm:async()=>({compounds:[{name:'A',usage:{projects:['private']},
    note:'secret',transitions:[{ce:20,intensity_note:'secret'}]}]})},true);
  const result=await callReadTool(reg,'search_mrm',{});
  assert.equal(result.isError,undefined);
  assert.doesNotMatch(result.content[0].text,/private|secret/);
  assert.match(result.content[0].text,/"ce":20/);
});
