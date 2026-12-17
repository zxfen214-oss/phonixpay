import {useEffect,useState} from "react";
import {supabase} from "@/integrations/supabase/client";
type Candidate={target_id:string;username:string;region:string;current_crs:string;legacy_id:string;old_username:string;old_region:string;original_amount:string;effective_currency:string;club_currency:string;effective_crs:string|null;club_crs:string|null;needs_review:boolean;duplicate_match:boolean;restored:boolean};
function formatted(n:string|null){if(n===null)return "Unavailable";const [a,b]=n.split(".");return a.replace(/\B(?=(\d{3})+(?!\d))/g,",")+(b?"."+b:"");}
export default function AdminRestorePanel({onRestored}:{onRestored:()=>void}){
 const [rows,setRows]=useState<Candidate[]>([]);
 const [loading,setLoading]=useState(true);
 const [notice,setNotice]=useState("");
 const [query,setQuery]=useState("");
 const [selected,setSelected]=useState<Candidate|null>(null);
 const [basis,setBasis]=useState<"effective"|"club"| "">("");
 const [verified,setVerified]=useState(false);
 const [busy,setBusy]=useState(false);
 async function load(){setLoading(true);try{const {data,error}=await (supabase as any).rpc("phonix_admin_restore_candidates");if(error)throw error;setRows(Array.isArray(data)?data:[]);}catch{setRows([]);setNotice("Admin access denied or records temporarily unavailable.");}finally{setLoading(false);}}
 useEffect(()=>{void load();},[]);
 async function restore(){if(!selected||!basis||!verified||busy)return;setBusy(true);setNotice("");try{const {data,error}=await (supabase as any).rpc("phonix_admin_restore_balance",{p_target:selected.target_id,p_legacy:selected.legacy_id,p_basis:basis});if(error||!data)throw error||new Error();setNotice("Restored "+formatted(data.restored_crs)+" CRS to "+selected.username+".");setSelected(null);setVerified(false);await load();onRestored();}catch{setNotice("Restore rejected. Check the account match, conversion and previous restorations.");}finally{setBusy(false);}}
 return <section className="rounded-2xl border border-border bg-card p-5 space-y-4">
 <div className="flex justify-between items-center gap-2"><h2 className="text-xl font-bold">Admin · Restore old balances</h2><button onClick={load} disabled={loading||busy} className="underline text-sm">Refresh</button></div>
 <p className="text-sm text-muted-foreground">Matches new registrations to archived usernames. Confirm the person's ownership before restoring. Each old balance can be credited only once.</p>
 <label className="block text-sm">Find username<input value={query} onChange={e=>setQuery(e.target.value)} className="block w-full rounded-lg border p-2 bg-background" placeholder="Search matching accounts"/></label>
 {notice&&<p role="status" className="text-sm">{notice}</p>}
 {loading?<p>Loading matches…</p>:rows.length===0?<p>No matching new accounts yet.</p>:rows.filter(r=>r.username.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>Number(a.restored === true)-Number(b.restored === true)||a.username.localeCompare(b.username)).map(r=><article key={r.target_id+r.legacy_id} className="border rounded-xl p-3 space-y-2">
 <div className="flex justify-between gap-2"><strong>{r.username}</strong><span className="text-xs">{r.restored?"Restored / already claimed":"Eligible for review"}</span></div>
 <p className="text-xs">Old username: {r.old_username} · {r.old_region} → {r.region}</p>
 <p className="text-sm">Current balance: {formatted(r.current_crs)} CRS</p>
 <p className="font-semibold">{formatted(r.effective_crs)} CRS available{r.needs_review?" (review required)":""}</p>
 {r.duplicate_match&&<p className="text-sm text-amber-600">Multiple old records share this username. Confirm the correct person and record.</p>}
 <button disabled={r.restored||busy} onClick={()=>{setSelected(r);setBasis(r.needs_review?"":"effective");setVerified(false);}} className="w-full rounded-lg bg-primary text-primary-foreground p-2 disabled:opacity-40">Review restoration</button>
 </article>)}
 {selected&&<div className="border-2 rounded-xl p-4 space-y-3"><h3 className="font-bold">Confirm restoration for {selected.username}</h3>
 <p className="text-sm">Historical record: {selected.old_username} · {selected.old_region} · {formatted(selected.original_amount)} original units</p>
 {selected.needs_review?<><p className="text-sm">The old preference and club ledger disagree. Choose the correct basis after reviewing the historical record.</p>
 <label className="block text-sm"><input type="radio" checked={basis==="effective"} onChange={()=>setBasis("effective")}/> Recorded preference: {formatted(selected.effective_crs)} CRS ({selected.effective_currency})</label>
 <label className="block text-sm"><input type="radio" checked={basis==="club"} onChange={()=>setBasis("club")}/> Club ledger: {formatted(selected.club_crs)} CRS ({selected.club_currency})</label></>:<p>Credit {formatted(selected.effective_crs)} CRS to the existing new balance.</p>}
 <label className="flex gap-2 text-sm"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> I confirmed this is the original account owner and selected the correct record.</label>
 <button disabled={!basis||!verified||busy} onClick={restore} className="w-full rounded-lg bg-primary text-primary-foreground p-2 disabled:opacity-40">{busy?"Restoring…":"Restore balance in CRS"}</button>
 <button disabled={busy} onClick={()=>setSelected(null)} className="w-full underline">Cancel</button></div>}
 </section>;
}
