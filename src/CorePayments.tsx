import {useEffect,useRef,useState} from "react";
import {supabase} from "@/integrations/supabase/client";
import {HapticButton} from "@/components/HapticButton";
import {Input} from "@/components/ui/input";
import {ArrowUpRight, CreditCard, TrendingUp} from "lucide-react";
type Stock={id:string;ticker:string;name:string;price_crs:string;shares:number};
type Card={id:string;balance_crs:string;active:boolean};
type Pending={fn:string;args:Record<string,string|number>;label:string};
const allowed=["phonix_transfer_crs","phonix_stock_trade","phonix_card_create","phonix_card_funds"];
const fmt=(n:string)=>n.replace(/\B(?=(\d{3})+(?!\d))/g,",");
export default function CorePayments({page,userId,balance,onCommitted}:{page:string;userId:string;balance:string;onCommitted:()=>void}){
 const storageKey="phonix_pending_v2_"+userId;
 const [pending,setPending]=useState<Pending|null>(()=>{try{const p=JSON.parse(sessionStorage.getItem(storageKey)||"null");return p&&allowed.includes(p.fn)&&p.args?.p_request?p:null;}catch{return null;}});
 const [stocks,setStocks]=useState<Stock[]>([]);
 const [cards,setCards]=useState<Card[]>([]);
 const [loaded,setLoaded]=useState(false);
 const [busy,setBusy]=useState(false);const lock=useRef(false);
 const [notice,setNotice]=useState("");
 const [recipient,setRecipient]=useState("");const [amount,setAmount]=useState("");
 const [selected,setSelected]=useState("");const [side,setSide]=useState<"buy"|"sell">("buy");const [shares,setShares]=useState("");
 const [cardId,setCardId]=useState("");const [cardMode,setCardMode]=useState<"deposit"|"withdraw">("deposit");
 const [confirmation,setConfirmation]=useState<Pending|null>(null);
 const stock=stocks.find(s=>s.id===selected);
 const card=cards.find(c=>c.id===cardId);
 async function load(){const r=await (supabase as any).rpc("phonix_my_products");if(!r.error&&r.data){setStocks(r.data.stocks);setCards(r.data.cards);setLoaded(true);}else setNotice("Could not load products. Refresh and retry.");}
 useEffect(()=>{void load();},[userId,page]);
 function prepare(fn:string,args:Pending["args"],label:string){if(busy||pending||lock.current)return;setNotice("");setConfirmation({fn,args:{...args,p_request:crypto.randomUUID()},label});}
 async function execute(p:Pending){
  if(lock.current)return;lock.current=true;setBusy(true);setConfirmation(null);setNotice("");
  try{
   sessionStorage.setItem(storageKey,JSON.stringify(p));setPending(p);
   const {data,error}=await (supabase as any).rpc(p.fn,p.args);
   if(error){
    // PostgreSQL errors indicate a rolled-back request. Network failures may be ambiguous.
    if(["P0001","22003","22P02","42501","23514","23505"].includes(error.code)){
     sessionStorage.removeItem(storageKey);setPending(null);setNotice(error.message||"Request rejected.");
    }else setNotice("Outcome not confirmed. Retry the same request to avoid duplicate payment.");
    return;
   }
   if(!data?.request_id||data.request_id!==p.args.p_request){setNotice("Outcome not confirmed. Retry the same request.");return;}
   sessionStorage.removeItem(storageKey);setPending(null);setAmount("");setShares("");setNotice("Completed successfully. Balance updated.");onCommitted();await load();
  }catch{setNotice("Outcome not confirmed. Retry the same request.");}
  finally{lock.current=false;setBusy(false);}
 }
 const validAmount=/^\d{1,22}(\.\d{1,2})?$/.test(amount)&&/[1-9]/.test(amount);
 const disabled=busy||!!pending||!!confirmation;
 return <div className="space-y-5">
 <h1 className="text-2xl font-bold">{page==="/transfer"?"Send Money":page==="/stocks"?"Stock Market":"Virtual Cards"}</h1>
 <div className="glass-card rounded-2xl p-4"><p className="text-xs text-muted-foreground">Available account balance</p><p className="text-2xl font-bold break-all">{fmt(balance)} CRS</p></div>
 {pending&&<div className="border rounded-xl p-4 space-y-2"><p className="font-semibold">Pending request</p><p>{pending.label}</p><HapticButton disabled={busy} onClick={()=>execute(pending)}>{busy?"Checking…":"Retry same request"}</HapticButton></div>}
 {notice&&<p role="status" className="text-sm">{notice}</p>}
 {page==="/transfer"?<form onSubmit={e=>{e.preventDefault();if(validAmount&&recipient.trim())prepare("phonix_transfer_crs",{p_username:recipient.trim(),p_amount:amount},"Send "+amount+" CRS to "+recipient.trim());}} className="glass-card rounded-3xl p-5 space-y-4">
 <label className="block space-y-2">Recipient username<Input value={recipient} onChange={e=>setRecipient(e.target.value)} placeholder="@username" required maxLength={33} disabled={disabled}/></label>
 <label className="block space-y-2">Amount (CRS)<Input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00" required disabled={disabled}/></label>
 <p className="text-xs text-muted-foreground">CRS-only preview · No transfer fees.</p>
 <HapticButton className="gradient-primary w-full h-12 rounded-xl" disabled={disabled||!validAmount||!recipient.trim()}><ArrowUpRight className="w-4 h-4 mr-2"/>Continue</HapticButton></form>:
 page==="/stocks"?<><p className="text-sm text-muted-foreground">Fictional shares · archived CRS prices fixed for this preview · up to 500 shares per company.</p>
 <div className="grid gap-3 sm:grid-cols-2">{stocks.map(s=><button type="button" disabled={disabled} key={s.id} onClick={()=>{setSelected(s.id);setShares("");}} className={"glass-card rounded-2xl p-4 text-left space-y-1 border "+(selected===s.id?"border-primary":"border-transparent")}><TrendingUp className="w-5 h-5 text-primary"/><p className="font-bold">{s.ticker} · {s.name}</p><p>{fmt(s.price_crs)} CRS/share</p><p className="text-sm text-muted-foreground">{s.shares} shares held</p></button>)}</div>
 {stock&&<form onSubmit={e=>{e.preventDefault();if(/^\d{1,3}$/.test(shares)&&Number(shares)>0&&Number(shares)<=500)prepare("phonix_stock_trade",{p_stock:stock.id,p_side:side,p_shares:Number(shares),p_price:stock.price_crs},side+" "+shares+" "+stock.ticker+" shares at "+stock.price_crs+" CRS/share");}} className="glass-card p-5 rounded-2xl space-y-3"><h2 className="font-bold">{stock.name}</h2><select value={side} onChange={e=>setSide(e.target.value as "buy"|"sell")} disabled={disabled} className="w-full h-12 rounded-xl bg-background border px-3"><option value="buy">Buy</option><option value="sell">Sell</option></select><label className="block">Shares<Input type="number" min={1} max={500} step={1} value={shares} onChange={e=>setShares(e.target.value)} required disabled={disabled}/></label><HapticButton className="gradient-primary w-full" disabled={disabled||!shares}>Review trade</HapticButton></form>}</>:
 <><p className="text-sm text-muted-foreground">Internal virtual CRS wallets. Merchant payments and NFC are not enabled.</p><HapticButton className="gradient-primary w-full" disabled={disabled||!loaded||cards.length>=10} onClick={()=>prepare("phonix_card_create",{},"Create a new virtual CRS wallet")}>Create Virtual Card</HapticButton>
 <div className="grid gap-3 sm:grid-cols-2">{cards.map(c=><button key={c.id} disabled={disabled||!c.active} onClick={()=>{setCardId(c.id);setAmount("");}} className={"rounded-2xl gradient-primary text-white p-5 text-left space-y-3 border-2 "+(cardId===c.id?"border-foreground":"border-transparent")}><CreditCard className="w-6 h-6"/><p>PhonixPay · CRS</p><p className="text-xl font-bold break-all">{fmt(c.balance_crs)} CRS</p><p className="text-xs">Wallet {c.id.slice(-8)} · {c.active?"Active":"Frozen"}</p></button>)}</div>
 {card&&<form onSubmit={e=>{e.preventDefault();if(validAmount)prepare("phonix_card_funds",{p_card:card.id,p_mode:cardMode,p_amount:amount},(cardMode==="deposit"?"Deposit ":"Withdraw ")+amount+" CRS "+(cardMode==="deposit"?"to":"from")+" wallet "+card.id.slice(-8));}} className="glass-card p-5 rounded-2xl space-y-3"><select value={cardMode} onChange={e=>setCardMode(e.target.value as "deposit"|"withdraw")} className="w-full h-12 rounded-xl bg-background border px-3" disabled={disabled}><option value="deposit">Deposit from account</option><option value="withdraw">Withdraw to account</option></select><label className="block">Amount (CRS)<Input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} required disabled={disabled}/></label><HapticButton className="gradient-primary w-full" disabled={disabled||!validAmount}>Review</HapticButton></form>}</>}
 {confirmation&&<div role="dialog" aria-label="Confirm operation" className="glass-card-strong border rounded-2xl p-5 space-y-4"><h2 className="font-bold">Confirm operation</h2><p>{confirmation.label}</p><HapticButton className="gradient-primary w-full" disabled={busy} onClick={()=>execute(confirmation)}>Confirm</HapticButton><HapticButton variant="outline" className="w-full" onClick={()=>setConfirmation(null)}>Cancel</HapticButton></div>}
 </div>;
}
