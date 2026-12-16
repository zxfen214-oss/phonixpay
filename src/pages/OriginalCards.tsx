import {useState,useEffect,useRef} from "react";
import {CreditCard,Building2,Plus,Download,Wallet,ArrowDownToLine,ArrowUpFromLine,Eye,EyeOff,Pencil,Trash2} from "lucide-react";
import {HapticButton} from "@/components/HapticButton";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Tabs,TabsList,TabsTrigger,TabsContent} from "@/components/ui/tabs";
import {Switch} from "@/components/ui/switch";
import {CardsLoadingSkeleton} from "@/components/Skeleton";
import {useIsMobile} from "@/hooks/use-mobile";
import {formatNumberWithCommas} from "@/lib/formatNumber";
import {supabase} from "@/integrations/supabase/client";
import {runOperation,pendingOperation} from "@/lib/freshOperations";
import {toast} from "sonner";
type Card={id:string;balance:string;active:boolean};
const fmt=(v:string)=>"₡"+formatNumberWithCommas(v)+" CRS";
export default function OriginalCards({userId,balance,onCommitted}:{userId:string;balance:string;onCommitted:()=>void}){
 const [cards,setCards]=useState<Card[]>([]);const [isLoadingCards,setIsLoadingCards]=useState(true);
 const [activeTab,setActiveTab]=useState("cards");const [activeCardId,setActiveCardId]=useState<string|null>(null);
 const [revealed,setRevealed]=useState<string|null>(null);const stacked=useIsMobile()&&cards.length>1;
 const [cardFundsModal,setCardFundsModal]=useState<{card:Card;mode:"deposit"|"withdraw"}|null>(null);const [cardFundsAmount,setCardFundsAmount]=useState("");
 const [cardFundsBusy,setCardFundsBusy]=useState(false);const [pending,setPending]=useState(()=>pendingOperation(userId));const lock=useRef(false);const [createOpen,setCreateOpen]=useState(false);
 const disabled=cardFundsBusy||!!pending;const raw=cardFundsAmount.replace(/,/g,"");const validAmount=/^\d{1,22}(\.\d{1,2})?$/.test(raw)&&/[1-9]/.test(raw);
 async function load(){setIsLoadingCards(true);try{const r=await (supabase as any).rpc("phonix_my_products");if(r.error||!r.data)throw Error();setCards(r.data.cards.map((c:any)=>({id:c.id,balance:c.balance_crs,active:c.active})));}catch{toast.error("Could not load cards.");}finally{setIsLoadingCards(false);}}
 useEffect(()=>{void load();},[userId]);
 async function perform(fn:string,args:Record<string,string>,label:string,retry=false){if(lock.current)return;lock.current=true;setCardFundsBusy(true);try{await runOperation(userId,fn,args,label,retry);setCardFundsModal(null);setCardFundsAmount("");setCreateOpen(false);onCommitted();await load();toast.success("Operation completed.");}catch(e){toast.error(e instanceof Error?e.message:"Operation not confirmed");}finally{setPending(pendingOperation(userId));setCardFundsBusy(false);lock.current=false;}}
 const createCard=()=>setCreateOpen(true);
 const handleCardFundsSubmit=()=>{if(cardFundsModal&&validAmount&&!disabled)void perform("phonix_card_funds",{p_card:cardFundsModal.card.id,p_mode:cardFundsModal.mode,p_amount:raw},cardFundsModal.mode+" "+raw+" CRS");};
 return (
 <div className="p-4 md:p-8"><div className="max-w-3xl mx-auto space-y-6">
 <div className="flex items-center justify-between"><h1 className="text-2xl font-bold text-foreground">Cards & Banks</h1><div className="flex items-center gap-1"><HapticButton variant="ghost" size="icon" className="rounded-full" title="Import unavailable" disabled><Download className="w-5 h-5"/></HapticButton><HapticButton variant="ghost" size="icon" className="rounded-full" onClick={createCard} disabled={disabled||activeTab!=="cards"}><Plus className="w-5 h-5"/></HapticButton></div></div>
 <p className="text-xs text-muted-foreground">Internal CRS virtual wallets only. Regional card products, merchant payments, NFC and bank imports are not enabled.</p>
 {pending&&<div className="glass-card rounded-xl p-3 space-y-2"><p>Pending: {pending.label}</p><HapticButton disabled={cardFundsBusy} onClick={()=>perform("phonix_card_create",{},"Pending operation",true)}>Retry same request</HapticButton></div>}
 <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
 <TabsList className="grid w-full grid-cols-2 rounded-xl"><TabsTrigger value="cards" className="rounded-lg text-xs"><CreditCard className="w-4 h-4 mr-1"/>Cards</TabsTrigger><TabsTrigger value="banks" className="rounded-lg text-xs"><Building2 className="w-4 h-4 mr-1"/>Banks</TabsTrigger></TabsList>
 <TabsContent value="cards" className="mt-4">
 {isLoadingCards?<CardsLoadingSkeleton/>:cards.length===0?(
              <div className="text-center py-16 animate-fade-in-up">
                <div className="w-20 h-20 mx-auto rounded-full bg-muted flex items-center justify-center mb-4">
                  <CreditCard className="w-10 h-10 text-muted-foreground" />
                </div>
                <p className="font-semibold text-foreground">No Virtual Cards</p>
                <p className="text-sm text-muted-foreground mt-1 mb-6">Create your first virtual card</p>
                <div className="flex flex-col gap-3 max-w-xs mx-auto">
                  <HapticButton 
                    className="gradient-primary rounded-xl px-6 h-12"
                    onClick={createCard} disabled={disabled}
                  >
                    <Plus className="w-5 h-5 mr-2" />
                    Create Card
                  </HapticButton>
                  <HapticButton 
                    variant="outline"
                    className="rounded-xl px-6 h-12"
                    disabled
                  >
                    <Download className="w-5 h-5 mr-2" />
                    Import AMEX Card
                  </HapticButton>
                </div>
              </div>
 ):<div className={stacked?"pb-2":"space-y-6"}>
 {cards.map((card,index)=>{const isOpen=!stacked||activeCardId===card.id;return <div key={card.id} className="animate-fade-in-up transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]" style={{animationDelay:index*0.1+"s",marginTop:stacked?(index===0?0:isOpen?20:-132):undefined,zIndex:isOpen?40:index,position:stacked?"relative":undefined,transform:stacked&&isOpen?"scale(1)":stacked?"scale(0.97)":undefined}} onClick={()=>{if(stacked)setActiveCardId(p=>p===card.id?null:card.id);}}>
 <div className={"wallet-card-face "+(!card.active?"grayscale opacity-60":"")}><div className="wallet-card-default absolute inset-0 p-6"><p className="font-bold text-lg">PhonixPay</p><CreditCard className="absolute right-6 top-6 h-8 w-8 opacity-60"/><p className="absolute bottom-8 left-6 font-bold text-xl">CRS</p></div><div className="absolute top-3 right-3 flex gap-1 wallet-card-controls rounded-full p-1" onClick={e=>e.stopPropagation()}><HapticButton variant="ghost" size="icon" className="h-8 w-8" disabled title="Rename unavailable"><Pencil className="h-4 w-4"/></HapticButton><HapticButton variant="ghost" size="icon" className="h-8 w-8" onClick={()=>setRevealed(v=>v===card.id?null:card.id)}>{revealed===card.id?<EyeOff className="h-4 w-4"/>:<Eye className="h-4 w-4"/>}</HapticButton><HapticButton variant="ghost" size="icon" className="h-8 w-8" disabled title="Delete unavailable"><Trash2 className="h-4 w-4"/></HapticButton></div>{revealed===card.id&&<div className="wallet-card-details absolute inset-x-3 bottom-3 rounded-xl p-3 space-y-2"><p className="font-mono text-xs break-all">Wallet ID: {card.id}</p><p className="text-xs">Internal wallet · No payment card credentials</p></div>}</div>
 {isOpen&&<><div className="mt-3 px-2 flex items-center justify-between animate-fade-in"><p className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary">Virtual CRS wallet</p><div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">{card.active?"Active":"Frozen"}</span><Switch checked={card.active} disabled/></div></div>
 <div className="mt-3 rounded-2xl glass-card p-4 flex items-center justify-between gap-3 flex-wrap" onClick={e=>e.stopPropagation()}><div><p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">Card balance</p><p className="text-xl font-bold text-foreground tabular-nums">{fmt(card.balance)}</p></div><div className="flex items-center gap-2"><HapticButton variant="outline" className="rounded-xl h-10 text-xs" disabled={disabled||!card.active} onClick={()=>{setCardFundsAmount("");setCardFundsModal({card,mode:"deposit"});}}><ArrowDownToLine className="w-4 h-4 mr-1"/>Add funds</HapticButton><HapticButton variant="outline" className="rounded-xl h-10 text-xs" disabled={disabled||!card.active} onClick={()=>{setCardFundsAmount("");setCardFundsModal({card,mode:"withdraw"});}}><ArrowUpFromLine className="w-4 h-4 mr-1"/>Withdraw</HapticButton></div></div></>}
 </div>;})}
 <div className="flex gap-3"><HapticButton variant="outline" className="flex-1 h-14 rounded-2xl glass-card border-dashed" onClick={createCard} disabled={disabled||cards.length>=10}><Plus className="w-5 h-5 mr-2"/>Create</HapticButton><HapticButton variant="outline" className="flex-1 h-14 rounded-2xl glass-card border-dashed" disabled><Download className="w-5 h-5 mr-2"/>Import AMEX</HapticButton></div>
 </div>}</TabsContent>
 <TabsContent value="banks" className="mt-4">
              <div className="text-center py-16 animate-fade-in-up">
                <div className="w-20 h-20 mx-auto rounded-full bg-muted flex items-center justify-center mb-4">
                  <Building2 className="w-10 h-10 text-muted-foreground" />
                </div>
                <p className="font-semibold text-foreground">No Banks</p>
                <p className="text-sm text-muted-foreground mt-1 mb-6">
                  Bank integration is temporarily unavailable.
                </p>
                <div className="flex gap-2 justify-center">
                  <HapticButton
                    className="gradient-primary rounded-xl px-6 h-12"
                    disabled
                  >
                    <Download className="w-5 h-5 mr-2" />
                    Import Bank
                  </HapticButton>
                  <HapticButton
                    variant="outline"
                    className="rounded-xl px-6 h-12"
                    disabled
                  >
                    <Plus className="w-5 h-5 mr-2" />
                    Create
                  </HapticButton>
                </div>
              </div>
 </TabsContent></Tabs></div>
 {createOpen&&<div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"><div className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-5 animate-scale-in"><h2 className="text-xl font-bold">Create Virtual Card</h2><p className="text-sm text-muted-foreground">Create an internal CRS wallet with a zero balance.</p><HapticButton className="w-full gradient-primary rounded-xl" disabled={disabled||cards.length>=10} onClick={()=>perform("phonix_card_create",{},"Create virtual wallet")}>Create</HapticButton><HapticButton variant="outline" className="w-full" onClick={()=>setCreateOpen(false)}>Cancel</HapticButton></div></div>}
      {cardFundsModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => { setCardFundsModal(null); setCardFundsAmount(''); }}
        >
          <div
            className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-5 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center mb-4">
                <Wallet className="w-8 h-8 text-primary" />
              </div>
              <h2 className="text-xl font-bold text-foreground">
                {cardFundsModal.mode === 'deposit' ? 'Add funds to card' : 'Withdraw from card'}
              </h2>
              <p className="text-sm text-muted-foreground mt-1 tabular-nums">
                Card balance: {fmt(cardFundsModal.card.balance)}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                Account balance: {fmt(balance)}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="cardFundsAmount" className="text-sm font-medium">Amount (CRS)</Label>
                <button
                  type="button"
                  className="text-xs font-semibold text-primary hover:underline"
                  onClick={()=>setCardFundsAmount(formatNumberWithCommas(cardFundsModal.mode==='deposit'?balance:cardFundsModal.card.balance))}
                >
                  Max
                </button>
              </div>
              <Input
                id="cardFundsAmount"
                inputMode="decimal"
                placeholder="0.00"
                value={cardFundsAmount}
                onChange={(e) => setCardFundsAmount(formatNumberWithCommas(e.target.value))}
                className="h-14 rounded-xl text-xl font-semibold tabular-nums"
              />
              <p className="text-xs text-muted-foreground">
                CRS funds move atomically between your account and virtual wallet.
              </p>
            </div>

            <div className="flex gap-3">
              <HapticButton
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => { setCardFundsModal(null); setCardFundsAmount(''); }}
              >
                Cancel
              </HapticButton>
              <HapticButton
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={handleCardFundsSubmit}
                disabled={!validAmount || cardFundsBusy || !!pending}
              >
                {cardFundsBusy ? 'Processing...' : cardFundsModal.mode === 'deposit' ? 'Add funds' : 'Withdraw'}
              </HapticButton>
            </div>
          </div>
        </div>
      )}

 </div>);
}
