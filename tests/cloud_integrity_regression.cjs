'use strict';
const assert=require('node:assert/strict'),{webcrypto,createHash}=require('node:crypto');
const {buildManifest,validateManifest,verifyOriginal,verifyReceipt}=require('../viewer/cloud-integrity.js');
const projectId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';
const refs=[{label:'s/images/HE',blobId:'x'},{label:'s/msiFiles/a',blobId:'y'},{label:'s/msiSeries/a',blobId:'y'},{label:'roiMedia/p',blobId:'z'}];
async function chunkedHashRegression(){
 const chunk=1024*1024;
 const bytes=Buffer.alloc(2*chunk+1);
 for(let i=0;i<bytes.length;i++)bytes[i]=i&255;
 class BoundedBlob extends Blob {
  constructor(parts){super(parts);this.ranges=[];}
  async arrayBuffer(){throw Error('whole original read');}
  slice(start,end){assert.ok(end-start<=chunk);this.ranges.push([start,end]);return super.slice(start,end);}
 }
 const args={projectId,requestId,references:[refs[0]],subtle:webcrypto.subtle};
 for(const size of [chunk+1,chunk+55,chunk+56,chunk+63,chunk+64,2*chunk,2*chunk+1]){
  const input=bytes.subarray(0,size),blob=new BoundedBlob([input]);
  const expected=createHash('sha256').update(input).digest('hex');
  const manifest=await buildManifest({...args,readBlob:async id=>({id,blob})});
  assert.equal(manifest.assets[0].sha256,expected);
  assert.equal(manifest.assets[0].bytes,size);
  const ranges=[];for(let i=0;i<size;i+=chunk)ranges.push([i,Math.min(i+chunk,size)]);
  assert.deepEqual(blob.ranges,ranges);
  assert.ok(await verifyOriginal(manifest.assets[0],blob,args));
  assert.deepEqual(blob.ranges,[...ranges,...ranges]);
 }
 const blob=new BoundedBlob([bytes]);
 await assert.rejects(buildManifest({...args,maxBytes:chunk,readBlob:async id=>({id,blob})}),/CLOUD_ORIGINAL_SIZE_LIMIT/);
 assert.equal(blob.ranges.length,0);
 await assert.rejects(verifyOriginal({sha256:'0'.repeat(64),bytes:blob.size},blob,args),/CLOUD_ORIGINAL_MISMATCH/);
 const ac=new AbortController();
 class CancelBlob extends BoundedBlob{
  slice(start,end){const part=super.slice(start,end);return {arrayBuffer:async()=>{const value=await part.arrayBuffer();ac.abort();return value;}};}
 }
 const cancelled=new CancelBlob([bytes]);
 await assert.rejects(buildManifest({...args,signal:ac.signal,readBlob:async id=>({id,blob:cancelled})}),/CLOUD_INTEGRITY_CANCELLED/);
 assert.equal(cancelled.ranges.length,1);
 class ShortBlob extends BoundedBlob{slice(start,end){return super.slice(start,end-1);}}
 await assert.rejects(buildManifest({...args,readBlob:async id=>({id,blob:new ShortBlob([bytes])})}),/CLOUD_ORIGINAL_MISMATCH/);
}
async function main(){
 await chunkedHashRegression();
 const reads=[],readBlob=async id=>{reads.push(id);return {id,blob:new Blob([id==='x'||id==='z'?'abc':'xyz'])};};
 const args={projectId,requestId,references:refs,readBlob,subtle:webcrypto.subtle};
 const manifest=await buildManifest(args);
 assert.deepEqual(reads,['x','y','z']);assert.equal(manifest.assets.length,2);assert.equal(manifest.entries.length,4);
 assert.equal(manifest.entries[0].path,manifest.entries[3].path);
 const a=manifest.assets.find(x=>x.sha256==='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
 assert.ok(a);assert.equal(a.bytes,3);assert.ok(await verifyOriginal(a,new Blob(['abc']),args));
 await assert.rejects(verifyOriginal(a,new Blob(['abd']),args),/CLOUD_ORIGINAL_MISMATCH/);
 await assert.rejects(buildManifest({...args,readBlob:async()=>null}),/CLOUD_ORIGINAL_MISSING/);
 await assert.rejects(buildManifest({...args,maxBytes:2}),/CLOUD_ORIGINAL_SIZE_LIMIT/);
 await assert.rejects(buildManifest({...args,references:[refs[0],refs[0]]}),/CLOUD_MANIFEST_REFERENCE/);
 const ac=new AbortController();ac.abort();await assert.rejects(buildManifest({...args,signal:ac.signal}),/CLOUD_INTEGRITY_CANCELLED/);
 const paths=validateManifest(manifest,projectId);
 const invalid=structuredClone(manifest);invalid.assets[0].path=invalid.assets[0].path.replace(projectId,requestId);
 assert.throws(()=>validateManifest(invalid,projectId),/CLOUD_MANIFEST_ASSET/);
 assert.throws(()=>validateManifest({...manifest,entries:[]},projectId),/CLOUD_MANIFEST_UNREFERENCED/);
 const document={sections:[{id:'s'}],originalManifest:manifest};
 const updated_at='2026-12-07T00:00:00Z';
 const receipt={protocol:1,id:projectId,request_id:requestId,revision:3,updated_at};
 const remote={protocol:1,id:projectId,revision:3,display_name:'Private',document:structuredClone(document),asset_paths:[...paths].reverse(),updated_at};
 const input={projectId,requestId,expectedRevision:2,displayName:'Private',document,manifest,receipt,remote};
 assert.deepEqual(verifyReceipt(input),{verified:true,projectId,requestId,revision:3,assetCount:2});
 assert.throws(()=>verifyReceipt({...input,receipt:{...receipt,request_id:projectId}}),/CLOUD_RECEIPT_MISMATCH/);
 assert.throws(()=>verifyReceipt({...input,remote:{...remote,revision:4}}),/CLOUD_READBACK_MISMATCH/);
 assert.throws(()=>verifyReceipt({...input,remote:{...remote,asset_paths:[paths[0]]}}),/CLOUD_READBACK_MISMATCH/);
 assert.throws(()=>verifyReceipt({...input,remote:{...remote,document:{...document,sections:[]}}}),/CLOUD_READBACK_MISMATCH/);
 assert.throws(()=>verifyReceipt({...input,document:{sections:[]}}),/CLOUD_RECEIPT_MANIFEST/);
 console.log('Cloud integrity: PASS (SHA-256, byte deduplication, scoped manifest, missing/corrupt data, receipt and readback validation)');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
