// No network or browser storage: verify retry identity and secret handling at the client boundary.
import { readFile } from 'node:fs/promises';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
const source = (await readFile(new URL('../../src/lib/freshOperations.ts',import.meta.url),'utf8')).replace("import { supabase } from '@/integrations/supabase/client';",'const supabase = globalThis.__phonixTestSupabase;');
let responder;
globalThis.__phonixTestSupabase={rpc:(...args)=>responder(...args)};
const store=new Map();
globalThis.sessionStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,String(value)),removeItem:key=>store.delete(key)};
globalThis.window=new EventTarget();
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2021}}).outputText;
const {runOperation,pendingOperation}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
beforeEach(()=>store.clear());

test('uncertain outcomes retain original request while passwords stay out of storage',async()=>{
 let first;
 responder=async(_fn,args)=>{first={...args};return{error:{code:'NETWORK',message:'offline'}};};
 await assert.rejects(runOperation('qa-user','phonix_card_purchase',{p_product:'rsc',p_expected_price:'500.00',p_password:'do-not-store'},'Purchase'),/Retry the same request/);
 assert.ok(first.p_request);
 assert.ok(!JSON.stringify([...store.values()]).includes('do-not-store'));
 assert.equal(pendingOperation('qa-user').args.p_password,undefined);
 responder=async(fn,args)=>{assert.equal(fn,'phonix_card_purchase');assert.equal(args.p_request,first.p_request);assert.equal(args.p_expected_price,'500.00');assert.equal(args.p_password,'fresh-password');return{data:{request_id:args.p_request}};};
 await runOperation('qa-user','phonix_card_purchase',{p_expected_price:'1.00',p_password:'fresh-password'},'Retry',true);
 assert.equal(pendingOperation('qa-user'),null);
});

test('a mismatched acknowledgement cannot clear the recoverable request',async()=>{
 responder=async()=>({data:{request_id:'different'}});
 await assert.rejects(runOperation('qa-user','phonix_transfer_confirm',{p_quote:'original'},'Send'),/Outcome not confirmed/);
 assert.ok(pendingOperation('qa-user'));
});

test('a definitive rollback clears the request so the corrected form can be submitted',async()=>{
 responder=async()=>({error:{code:'P0001',message:'Insufficient CRS'}});
 await assert.rejects(runOperation('qa-user','phonix_transfer_confirm',{p_quote:'original'},'Send'),/Insufficient CRS/);
 assert.equal(pendingOperation('qa-user'),null);
});

test('double clicks cannot dispatch concurrent operations for one account',async()=>{
 let resolve, calls=0;
 responder=(_fn,args)=>{calls++;return new Promise(r=>{resolve=()=>r({data:{request_id:args.p_request}});});};
 const first=runOperation('qa-user','phonix_transfer_confirm',{p_quote:'original'},'Send');
 await assert.rejects(runOperation('qa-user','phonix_bill_pay',{p_amount:'10.00'},'Bill'),/already processing/);
 resolve();await first;assert.equal(calls,1);
});

const fallbackStore = new Map();
const normalSession = globalThis.sessionStorage;
globalThis.localStorage = {getItem:k=>fallbackStore.get(k)??null,setItem:(k,v)=>fallbackStore.set(k,String(v)),removeItem:k=>fallbackStore.delete(k)};
beforeEach(()=>{globalThis.sessionStorage=normalSession;fallbackStore.clear();});

test('blocked session storage uses persistent fallback without retaining secrets',async()=>{
 globalThis.sessionStorage={getItem:()=>{throw new Error('blocked')},setItem:()=>{throw new Error('blocked')},removeItem:()=>{throw new Error('blocked')}};
 responder=async()=>({error:{code:'NETWORK'}});
 await assert.rejects(runOperation('qa-user','phonix_card_purchase',{p_password:'private',p_product:'rsc'},'Purchase'),/Retry the same request/);
 const pending=pendingOperation('qa-user');assert.ok(pending.args.p_request);assert.equal(pending.args.p_password,undefined);assert.equal(fallbackStore.size,1);
 responder=async(fn,args)=>{assert.equal(args.p_request,pending.args.p_request);return {data:{request_id:args.p_request}};};
 await runOperation('qa-user','phonix_card_purchase',{p_password:'fresh'},'Purchase',true);assert.equal(pendingOperation('qa-user'),null);assert.equal(fallbackStore.size,0);
});
test('when both stores are blocked the request is not dispatched',async()=>{
 const saved=globalThis.localStorage; const blocked={getItem:()=>{throw Error()},setItem:()=>{throw Error()},removeItem:()=>{throw Error()}};
 globalThis.sessionStorage=blocked;globalThis.localStorage=blocked;let calls=0;responder=async()=>{calls++;};
 try{await assert.rejects(runOperation('qa-user','phonix_bill_pay',{p_amount:'1.00'},'Bill'),/No request was sent/);assert.equal(calls,0);}finally{globalThis.localStorage=saved;}
});
test('a missing RPC on first attempt is a definite rejection, not an indefinite lock',async()=>{
 responder=async()=>({error:{code:'PGRST202',message:'Function not found'}});
 await assert.rejects(runOperation('qa-user','phonix_update_settings',{},'Settings'),/Function not found/);assert.equal(pendingOperation('qa-user'),null);
});
test('an ambiguous operation is not discarded on a failed pre-execution retry',async()=>{
 responder=async()=>({error:{code:'NETWORK'}});await assert.rejects(runOperation('qa-user','phonix_transfer_confirm',{p_quote:'q'},'Send'),/Retry the same request/);const id=pendingOperation('qa-user').args.p_request;
 responder=async()=>({error:{code:'PGRST202',message:'Function not found'}});await assert.rejects(runOperation('qa-user','phonix_transfer_confirm',{},'Send',true),/Function not found/);assert.equal(pendingOperation('qa-user').args.p_request,id);
});
test('password-protected retry cannot send a request with omitted credentials from another tab',async()=>{
 let calls=0;responder=async()=>{calls++;return {error:{code:'NETWORK'}}};await assert.rejects(runOperation('qa-user','phonix_card_purchase',{p_password:'private'},'Purchase'),/Retry the same request/);
 await assert.rejects(runOperation('qa-user','phonix_update_settings',{},'Retry',true),/Confirm your current password in Cards/);assert.equal(calls,1);assert.ok(pendingOperation('qa-user'));
});


test('an uncertain payout survives SQL rejections until the same receipt is confirmed',async()=>{
 let original;
 responder=async(_fn,args)=>{original={...args};return{error:{code:'NETWORK',message:'Lost payout response'}};};
 await assert.rejects(runOperation('qa-admin','phonix_admin_payout',{p_username:'recipient',p_amount:'25.00',p_reason:'Event prize'},'Payout'),/Retry the same request/);
 for(const code of ['42501','P0001']){
  responder=async(fn,args)=>{assert.equal(fn,'phonix_admin_payout');assert.equal(args.p_request,original.p_request);assert.equal(args.p_amount,'25.00');return{error:{code,message:'Retry rejected before receipt lookup'}};};
  await assert.rejects(runOperation('qa-admin','phonix_admin_payout',{p_amount:'999.00'},'Retry payout',true),/Retry rejected/);
  assert.equal(pendingOperation('qa-admin').args.p_request,original.p_request);
 }
 responder=async(fn,args)=>{assert.deepEqual(args,original);return{data:{request_id:args.p_request,kind:'admin_payout',amount_crs:'25.00'}};};
 await runOperation('qa-admin','phonix_admin_payout',{},'Retry payout',true);assert.equal(pendingOperation('qa-admin'),null);
});
