'use strict';
// Dispatcher fault injection only. Real provenance/DB/remote contracts are
// additionally exercised by the update-journal Chromium and live staging tests.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../viewer/cloud-update-workflow.js'),'utf8');
function fixture({attempt=false,receipt=false,resolved=false,terminal=false}={}){
 const proof={binding:{requestId:'request',identity:'origin'}},calls=[];
 let row={id:'request',kind:'cloud-reserved-update-development',state:resolved?'resolved':'pending',provenance:structuredClone(proof)};
 if(attempt)row.sendAttempt={id:'first'};if(receipt)row.receiptEvidence={id:'receipt'};if(terminal)row.claimTermination={id:'terminal'};
 const control={fault:null,absent:false,after:null,reads:0};
 const ops={
  bindReserved:()=>({row:structuredClone(row)}),
  sendReserved:()=>{if(row.sendAttempt)throw Error('duplicate send');row.sendAttempt={id:'first'};row.receiptEvidence={id:'receipt'};return {row:structuredClone(row)};},
  recoverReservedReceipt:()=>{if(control.absent)return {state:'reserved-update-receipt-absent'};row.receiptEvidence={id:'receipt'};return {state:'retained-reserved-update-receipt',row:structuredClone(row)};},
  adoptReservedResult:()=>({adopted:true}),resolveReservedResult:()=>{row.state='resolved';return {row:structuredClone(row)};},
  recordResolvedClosure:()=>{row.closureIntent={id:'intent'};return {};},recordBaseClosure:()=>({}),
  terminateReservedClaim:()=>{row.claimTermination={id:'terminal'};return {};},terminateReservedReservation:()=>({}),
  recoverCompletedRequest:()=>({state:'recovered-completed-update-history',cacheState:'revalidation-required',row:structuredClone(row),history:{retained:true}})
 };
 const binding=Object.fromEntries(Object.entries(ops).map(([name,fn])=>[name,async args=>{calls.push(name);assert.deepEqual(args.expectedProvenance,proof);const result=fn();if(control.after)control.after(name);if(control.fault===name)throw Error('lost '+name);return result;}]));
 const context={module:{exports:{}},structuredClone,require:name=>name.includes('provenance')?{validatePrepared:p=>structuredClone(p),verifyPrepared:async()=>{}}:binding};vm.runInNewContext(source,context);
 const args={enableDevelopment:true,expectedProvenance:structuredClone(proof),mode:'send',attemptId:'one',updateJournal:{read:async()=>{control.reads++;return structuredClone(row);}}};
 return {run:extra=>context.module.exports.runReservedUpdate({...args,...extra}),args,calls,control,get row(){return structuredClone(row);}};
}
async function main(){
 const disabled=fixture();await assert.rejects(disabled.run({enableDevelopment:false}),/DISABLED/);await assert.rejects(disabled.run({mode:'retry-anything'}),/INPUT/);assert.equal(disabled.control.reads,0);
 const normal=fixture();assert.equal((await normal.run()).state,'completed-reserved-update-workflow');assert.equal(normal.calls.filter(x=>x==='sendReserved').length,1);
 const expected=normal.row;normal.calls.length=0;await normal.run();assert.deepEqual(normal.calls,['terminateReservedReservation','recoverCompletedRequest']);assert.deepEqual(normal.row,expected);
 const awaitSend=fixture();assert.equal((await awaitSend.run({mode:undefined})).state,'reserved-update-awaiting-explicit-send');assert.equal(awaitSend.row.sendAttempt,undefined);assert.deepEqual(awaitSend.calls,['bindReserved']);
 for(const mode of ['send','recover']){
  const absent=fixture({attempt:true});absent.control.absent=true;for(let i=0;i<2;i++)assert.equal((await absent.run({mode})).state,'reserved-update-needs-receipt-recovery');assert.ok(!absent.calls.includes('sendReserved'));assert.equal(absent.row.state,'pending');
 }
 const receiptOnly=fixture({attempt:true,receipt:true});await receiptOnly.run();assert.ok(!receiptOnly.calls.includes('sendReserved'));assert.ok(receiptOnly.calls.includes('recoverReservedReceipt'));
 const invalid=fixture({receipt:true});await assert.rejects(invalid.run(),/ATTEMPT_REQUIRED/);assert.ok(!invalid.calls.includes('sendReserved'));
 for(const phase of ['sendReserved','adoptReservedResult','resolveReservedResult','recordResolvedClosure','recordBaseClosure','terminateReservedClaim','terminateReservedReservation','recoverCompletedRequest']){
  const f=fixture();f.control.fault=phase;await assert.rejects(f.run(),new RegExp('lost '+phase));assert.ok(f.row.sendAttempt);const before=f.row;f.control.fault=null;f.calls.length=0;const done=await f.run();assert.equal(done.cacheState,'revalidation-required');assert.ok(!f.calls.includes('sendReserved'));assert.deepEqual(f.row.sendAttempt,before.sendAttempt);
 }
 const bindLost=fixture();bindLost.control.fault='bindReserved';await assert.rejects(bindLost.run(),/lost bindReserved/);assert.equal(bindLost.row.sendAttempt,undefined);bindLost.control.fault=null;assert.equal((await bindLost.run({mode:'recover'})).state,'reserved-update-awaiting-explicit-send');assert.ok(!bindLost.calls.includes('sendReserved'));
 const receiptLost=fixture({attempt:true});receiptLost.control.fault='recoverReservedReceipt';await assert.rejects(receiptLost.run(),/lost recoverReservedReceipt/);assert.ok(receiptLost.row.receiptEvidence);receiptLost.control.fault=null;await receiptLost.run();assert.ok(!receiptLost.calls.includes('sendReserved'));
 const frozen=fixture(),input=structuredClone(frozen.args.expectedProvenance),promise=frozen.run({expectedProvenance:input});input.binding.identity='changed';await promise;
 const changed=fixture();await assert.rejects(changed.run({updateJournal:{read:async()=>({...changed.row,id:'other'})}}),/REQUEST_CHANGED/);assert.equal(changed.calls.length,0);
 const cancelled=fixture(),controller=new AbortController();cancelled.control.after=name=>{if(name==='sendReserved')controller.abort();};await assert.rejects(cancelled.run({signal:controller.signal}),/CANCELLED/);assert.ok(cancelled.row.sendAttempt);cancelled.control.after=null;cancelled.calls.length=0;await cancelled.run();assert.ok(!cancelled.calls.includes('sendReserved'));
 console.log('Cloud update workflow: PASS (explicit first send only, no resend, absent receipt retention, every postcommit interruption, frozen input, stale identity, cancellation and historical recovery)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
