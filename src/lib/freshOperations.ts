import {supabase} from "@/integrations/supabase/client";
type Pending={fn:string;args:Record<string,string|number>;label:string};
const allowed=["phonix_transfer_crs","phonix_stock_trade","phonix_card_create","phonix_card_funds"];
const locks=new Set<string>();
export function pendingOperation(uid:string):Pending|null{try{const p=JSON.parse(sessionStorage.getItem("phonix_pending_v2_"+uid)||"null");return p&&allowed.includes(p.fn)&&p.args?.p_request?p:null;}catch{return null;}}
export async function runOperation(uid:string,fn:string,args:Record<string,string|number>,label:string,retry=false){
 if(!allowed.includes(fn)||locks.has(uid))throw new Error("Operation already processing");
 const existing=pendingOperation(uid);
 if(retry&&!existing)throw new Error('No pending request to retry.');
 if(existing&&!retry)throw new Error("Resolve the pending request first.");
 const p=existing??{fn,args:{...args,p_request:crypto.randomUUID()},label};
 const key="phonix_pending_v2_"+uid;locks.add(uid);
 try{
  sessionStorage.setItem(key,JSON.stringify(p));
  const {data,error}=await (supabase as any).rpc(p.fn,p.args);
  if(error){if(["P0001","22003","22P02","42501","23514","23505"].includes(error.code)){sessionStorage.removeItem(key);throw new Error(error.message||"Rejected");}throw new Error("Outcome not confirmed. Retry the same request.");}
  if(!data?.request_id||data.request_id!==p.args.p_request)throw new Error("Outcome not confirmed. Retry the same request.");
  sessionStorage.removeItem(key);return data;
 }finally{locks.delete(uid);}
}
