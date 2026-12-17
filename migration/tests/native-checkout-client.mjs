// Client boundary tests: synthetic RPC responses only, no credentials or network access.
import { readFile } from 'node:fs/promises';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
const source=(await readFile(new URL('../../src/lib/nativeCheckout.ts',import.meta.url),'utf8')).replace("import { nativeCheckoutClient as supabase } from '@/integrations/supabase/nativeCheckoutClient';",'const supabase=globalThis.__nativeCheckoutSupabase;');
let responder;
globalThis.__nativeCheckoutSupabase={rpc:(...args)=>responder(...args)};
const local=new Map(),session=new Map();
let storageReads=0;
const storage=map=>({getItem:key=>{storageReads++;return map.get(key)??null},setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key)});
globalThis.window=new EventTarget();
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2021}}).outputText;
const {payNativeCheckout,pendingNativeCheckout,nativeCardCredentialsValid}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const credentials={number:'5555 5555 5555 4444',month:'12',year:'30',security:'987',holder:'SYNTHETIC CARDHOLDER'};
const payload={checkoutId:'checkout-1',code:'QA-SHOP',expectedPrice:'10.00',details:{contact:'buyer@example.test',first_name:'',last_name:'',region:'CC',address:'',apartment:'',city:'',postal_code:'',billing_address:'',channel:'checkout',api_payment_id:null}};
const receipt=args=>({kind:'checkout_payment',request_id:args.p_request,payment_id:'payment-1',checkout_id:payload.checkoutId,api_payment_id:null,amount_crs:'10.00',created_at:'2026-12-17T12:00:00Z'});
const held=new Set();
const browserLocks={request:async(key,options,callback)=>{assert.equal(options.ifAvailable,true);if(held.has(key))return callback(null);held.add(key);try{return await callback({name:key});}finally{held.delete(key);}}};
beforeEach(()=>{local.clear();session.clear();held.clear();storageReads=0;globalThis.localStorage=storage(local);globalThis.sessionStorage=storage(session);Object.defineProperty(globalThis,'navigator',{configurable:true,writable:true,value:{locks:browserLocks}});});
const stored=()=>JSON.stringify([...local.values(),...session.values()]);

test('normal native numbers are accepted and temporary tokens/invalid fields are rejected',()=>{
 assert.equal(nativeCardCredentialsValid(credentials),true);
 for(const bad of [{number:'PP-'+'A'.repeat(32)},{number:'12345'},{month:'13'},{year:'2030'},{security:'12'},{holder:' '}])assert.equal(nativeCardCredentialsValid({...credentials,...bad}),false);
});
test('uncertain result persists only order data and retry uses the original ID, price and details',async()=>{
 let original;
 responder=async(fn,args)=>{assert.equal(fn,'phonix_native_checkout_pay');original=structuredClone(args);return{error:{code:'NETWORK'}}};
 await assert.rejects(payNativeCheckout({...payload,number:credentials.number,details:{...payload.details,security:credentials.security}},credentials),/not confirmed/);
 const pending=pendingNativeCheckout(payload.code,null);assert.ok(pending?.requestId);
 assert.equal(original.p_number,'5555555555554444');
 for(const value of [credentials.number,'5555555555554444',credentials.holder,'"month"','"year"','"security"'])assert.ok(!stored().includes(value),value+' leaked to storage');
 responder=async(fn,args)=>{assert.equal(args.p_request,original.p_request);assert.equal(args.p_expected_price,'10.00');assert.deepEqual(args.p_details,payload.details);assert.equal(args.p_security,'123');return{data:receipt(args)}};
 await payNativeCheckout({...payload,expectedPrice:'999.00',details:{...payload.details,contact:'changed'}},{...credentials,security:'123'},true);
 assert.equal(pendingNativeCheckout(payload.code,null),null);
});
test('a response with a wrong receipt, checkout or API ID cannot clear the request',async()=>{
 for(const change of [{request_id:'different'},{checkout_id:'other'},{api_payment_id:'other'},{payment_id:null},{amount_crs:'NaN'},{created_at:'invalid'}]){
   local.clear();session.clear();responder=async(_fn,args)=>({data:{...receipt(args),...change}});
   await assert.rejects(payNativeCheckout(payload,credentials),/not confirmed/);assert.ok(pendingNativeCheckout(payload.code,null));
 }
});
test('authorization failure and conflicts keep the same request even if reset is claimed',async()=>{
 let requestId;
 for(const kind of ['authorization_failed','request_conflict']){
  responder=async(_fn,args)=>{if(requestId)assert.equal(args.p_request,requestId);requestId=args.p_request;return{data:{kind,request_id:args.p_request,retry_safe_to_reset:true,message:kind}}};
  await assert.rejects(payNativeCheckout(payload,credentials,!!pendingNativeCheckout(payload.code,null)),new RegExp(kind));
  assert.equal(pendingNativeCheckout(payload.code,null).requestId,requestId);
 }
});
test('only an explicit matching no-charge rejection unlocks a corrected new payment',async()=>{
 let original;
 responder=async(_fn,args)=>{original=args.p_request;return{data:{kind:'payment_rejected',request_id:args.p_request,retry_safe_to_reset:true,message:'Insufficient funds'}}};
 await assert.rejects(payNativeCheckout(payload,credentials),/Insufficient funds/);assert.equal(pendingNativeCheckout(payload.code,null),null);
 responder=async(_fn,args)=>{assert.notEqual(args.p_request,original);return{data:receipt(args)}};await payNativeCheckout(payload,credentials);
});
test('SQL errors after an ambiguous attempt preserve the recoverable request',async()=>{
 responder=async()=>({error:{code:'NETWORK'}});await assert.rejects(payNativeCheckout(payload,credentials));const id=pendingNativeCheckout(payload.code,null).requestId;
 for(const code of ['P0001','PGRST202','23505']){responder=async()=>({error:{code}});await assert.rejects(payNativeCheckout(payload,credentials,true),/not confirmed/);assert.equal(pendingNativeCheckout(payload.code,null).requestId,id);}
});
test('a new submit cannot overwrite a pending request; simultaneous clicks dispatch once',async()=>{
 let resolve,calls=0;
 responder=(_fn,args)=>{calls++;return new Promise(done=>{resolve=()=>done({data:receipt(args)})})};
 const first=payNativeCheckout(payload,credentials);
 await assert.rejects(payNativeCheckout(payload,credentials),/already processing/);resolve();await first;assert.equal(calls,1);
 responder=async()=>({error:{code:'NETWORK'}});await assert.rejects(payNativeCheckout(payload,credentials));
 await assert.rejects(payNativeCheckout(payload,credentials),/Confirm the pending payment/);
});
test('new payments require shared storage; older session-only pending IDs can still be recovered',async()=>{
 const blocked={getItem:()=>{throw Error()},setItem:()=>{throw Error()},removeItem:()=>{throw Error()}};
 globalThis.localStorage=blocked;let calls=0;responder=async()=>{calls++};await assert.rejects(payNativeCheckout(payload,credentials),/No payment was sent/);assert.equal(calls,0);assert.equal(session.size,0);
 globalThis.localStorage=storage(local);responder=async()=>({error:{code:'NETWORK'}});await assert.rejects(payNativeCheckout(payload,credentials));
 for(const [key,value] of local)session.set(key,value);local.clear();globalThis.localStorage=blocked;
 const saved=pendingNativeCheckout(payload.code,null);assert.ok(saved);responder=async(_fn,args)=>{assert.equal(args.p_request,saved.requestId);return{data:receipt(args)}};
 await payNativeCheckout(payload,credentials,true);assert.equal(session.size,0);
 globalThis.sessionStorage=blocked;responder=async()=>{calls++};await assert.rejects(payNativeCheckout(payload,credentials),/No payment was sent/);assert.equal(calls,0);
});
test('independent tabs share a non-queued lock before reading or creating a request',async()=>{
 const other=await import('data:text/javascript;base64,'+Buffer.from(js+'\n// independent tab').toString('base64'));
 let release,calls=0;
 responder=(_fn,args)=>{calls++;return new Promise(resolve=>{release=()=>resolve({data:receipt(args)})})};
 const first=payNativeCheckout(payload,credentials);const readsBeforeSecond=storageReads;
 await assert.rejects(other.payNativeCheckout(payload,credentials),/another tab/);assert.equal(storageReads,readsBeforeSecond);assert.equal(calls,1);
 release();await first;assert.equal(held.size,0);
});
test('without Web Locks new payments fail closed but persisted IDs can still retry',async()=>{
 globalThis.navigator={};let calls=0;responder=async()=>{calls++};await assert.rejects(payNativeCheckout(payload,credentials),/Update your browser/);assert.equal(calls,0);assert.equal(local.size,0);
 globalThis.navigator={locks:browserLocks};responder=async()=>({error:{code:'NETWORK'}});await assert.rejects(payNativeCheckout(payload,credentials));const pending=pendingNativeCheckout(payload.code,null);
 globalThis.navigator={};responder=async(_fn,args)=>{assert.equal(args.p_request,pending.requestId);return{data:receipt(args)}};await payNativeCheckout(payload,credentials,true);assert.equal(pendingNativeCheckout(payload.code,null),null);
});
test('an unreadable saved request fails closed rather than starting a second payment',async()=>{
 responder=async()=>({error:{code:'NETWORK'}});await assert.rejects(payNativeCheckout(payload,credentials));const key=[...local.keys()][0];local.set(key,'{broken');let calls=0;responder=async()=>{calls++};await assert.rejects(payNativeCheckout(payload,credentials),/could not be read/);assert.equal(calls,0);
});
