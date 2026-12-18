import { usePendingOperation } from '@/lib/usePendingOperation';
import {useState,useRef,useEffect} from "react";
import {useNavigate,useSearchParams} from "react-router-dom";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {ArrowLeft,Download,Share2,ScanLine,Hash,Loader2,CheckCircle2,XCircle,Eye,EyeOff} from "lucide-react";
import PhonixLogo from "@/components/PhonixLogo";
import {HapticButton} from "@/components/HapticButton";
import {formatNumberWithCommas} from "@/lib/formatNumber";
import {Dialog,DialogContent,DialogHeader,DialogTitle} from "@/components/ui/dialog";

import {runOperation,pendingOperation} from "@/lib/freshOperations";
import { supabase } from "@/integrations/supabase/client";
import { formatCRS } from "@/lib/freshData";
import { positiveAmount } from "@/lib/cardMoney";
import { lazy, Suspense } from 'react';
import { CompactAmount } from '@/components/CompactAmount';
import { tryParseCRSInput, formatExactCRS, moneyCents } from '@/lib/compactMoney';
const OriginalQRScanner = lazy(() => import('@/components/OriginalQRScanner'));
const Transfer=({user,userId,onCommitted}:{user:{username:string;balance:string};userId:string;onCommitted:()=>void})=>{
 const navigate=useNavigate();const [searchParams]=useSearchParams();
 const [formData,setFormData]=useState({recipient:searchParams.get("to")||"",amount:searchParams.get("amount")||""});
 const [busy,setBusy]=useState(false);const lock=useRef(false);
 const [notice,setNotice]=useState("");const [review,setReview]=useState(false);
 const [quote,setQuote]=useState<any>(null);
 const [pending,setPending]=usePendingOperation(userId);
 const [showScanner,setShowScanner]=useState(false);const [showCodeInput,setShowCodeInput]=useState(false);const [transferCode,setTransferCode]=useState("");const [codeError,setCodeError]=useState("");
 const [receipt,setReceipt]=useState<{id:string;amount:string;recipient:string;date:string;total?:string;net?:string;tax?:string;tariff?:string}|null>(null);
 const receiptRef=useRef<HTMLDivElement>(null);const [isDownloading,setIsDownloading]=useState(false);const [hidePrivate,setHidePrivate]=useState(false);
 const recipientName=formData.recipient.trim().replace(/^@/,"");
 const raw = tryParseCRSInput(formData.amount) || '';
 const amountValid = !!raw && positiveAmount(raw) !== null;
 const [highFeeAccepted, setHighFeeAccepted] = useState(false);
 const highFee = !!quote && ((moneyCents(quote.tariff_crs) ?? 0n) >= (moneyCents(quote.amount_crs) ?? 1n));
 const tariffPercent = (() => {
   const rate = String(quote?.tariff_rate || '0');
   if (!/^\d+(?:\.\d{1,4})?$/.test(rate)) return '—';
   const [whole, fraction = ''] = rate.split('.');
   const basis = BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
   return `${basis / 100n}${basis % 100n ? '.' + String(basis % 100n).padStart(2, '0').replace(/0+$/, '') : ''}`;
 })();
 const self=recipientName.toLowerCase()===user.username.toLowerCase();
 const [validation,setValidation]=useState<{key:string;recipient:boolean;amount:boolean|null;reason?:string}|null>(null);
 const [validationError,setValidationError]=useState(false);
 const [publicReference,setPublicReference]=useState<string|null>(null);
 const validationKey=JSON.stringify([recipientName,amountValid?raw:null,user.balance]);
 const current=validation?.key===validationKey?validation:null;
 const recipientSyntax=/^[A-Za-z0-9_.-]{3,32}$/.test(recipientName);
 const recipientStatus= !recipientName?"idle":self||!recipientSyntax?"not_found":current?current.recipient?"found":"not_found":validationError?"idle":"checking";
 const amountStatus=!formData.amount?"idle":!amountValid||recipientStatus==="not_found"?"not_found":current?.amount===true?"found":current?.amount===false?"not_found":recipientStatus==="found"||recipientStatus==="checking"?"checking":"idle";
 const insufficientFunds=amountStatus==="not_found"&&current?.reason==="insufficient_funds";
 const isFormValid=recipientStatus==="found"&&amountStatus==="found";
 useEffect(()=>{
   let active=true;setValidationError(false);setValidation(null);
   if(!recipientSyntax||self)return;
   const timer=window.setTimeout(async()=>{try{
     const {data,error}=await (supabase as any).rpc("phonix_transfer_validate",{p_username:recipientName,p_amount:amountValid?raw:null});
     if(error||!data)throw error||new Error();
     if(active)setValidation({key:validationKey,recipient:data.recipient_available===true,amount:data.amount_allowed??null,reason:data.reason});
   }catch{if(active)setValidationError(true);}},400);
   return ()=>{active=false;window.clearTimeout(timer);};
 },[validationKey,recipientSyntax,self]);
 useEffect(()=>{let active=true;setPublicReference(null);if(receipt?.id)void (supabase as any).rpc("phonix_transaction_reference",{p_id:receipt.id}).then(({data,error}:any)=>{if(active&&!error&&typeof data==="string")setPublicReference(data);});return ()=>{active=false;};},[receipt?.id]);
 function handleRecipientChange(e:React.ChangeEvent<HTMLInputElement>){setFormData(v=>({...v,recipient:e.target.value}));}
 function handleAmountChange(e:React.ChangeEvent<HTMLInputElement>) {
   const value = e.target.value;
   if (value.length <= 40) setFormData(form => ({ ...form, amount: value }));
 }
 async function handleSubmit(){
   if(!isFormValid||busy||pending)return;
   setBusy(true);setNotice("");setQuote(null);setHighFeeAccepted(false);
   try{const {data,error}=await (supabase as any).rpc("phonix_transfer_quote",{p_username:formData.recipient.trim().replace(/^@/,""),p_amount:raw});if(error)throw error;setQuote(data);setReview(true);}
   catch(e:any){setNotice(e.message||"Could not calculate transfer fees.");}finally{setBusy(false);}
 }
 function handleCodeSubmit(){const [recipient,amount="",...extra]=transferCode.trim().split(":");if(extra.length||!/^@?[A-Za-z0-9_.-]{3,32}$/.test(recipient)||amount&&!/^\d{1,22}(\.\d{1,2})?$/.test(amount)){setCodeError("Invalid transfer code");return;}setFormData({recipient,amount});setShowCodeInput(false);setTransferCode("");}
 async function perform(retryMode=false){
 if(lock.current || (!retryMode && highFee && !highFeeAccepted))return;lock.current=true;setBusy(true);setReview(false);setNotice("");
 try{const r=await runOperation(userId,"phonix_transfer_confirm",{p_quote:quote?.quote_id||quote?.id||""},"Send "+raw+" CRS to "+formData.recipient,retryMode);
 if(r.kind==="transfer")setReceipt({id:r.request_id,amount:r.amount_crs,recipient:r.recipient||quote?.recipient||formData.recipient,date:r.created_at,total:r.total_crs,net:r.net_crs,tax:r.tax_crs,tariff:r.tariff_crs});else setNotice("Pending operation completed.");
 }catch(e){setNotice(e instanceof Error?e.message:"Unable to complete transfer");}finally{setPending(pendingOperation(userId));setBusy(false);lock.current=false;}
 }

 const send=()=>perform();const retry=()=>perform(true);
 if(showScanner)return <Suspense fallback={<p role="status" className="p-8">Loading scanner…</p>}><OriginalQRScanner onClose={()=>setShowScanner(false)} onScan={(recipient,amount)=>{setFormData({recipient,amount});setShowScanner(false);}}/></Suspense>;
  const downloadReceipt = async () => {
    if (!receiptRef.current) return;
    setIsDownloading(true);
    try {
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(receiptRef.current, {
        backgroundColor: null,
        scale: 2,
      });
      const link = document.createElement('a');
      link.download = `PhonixPay-Receipt-${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (err) {
      console.error('Failed to download receipt:', err);
    }
    setIsDownloading(false);
  };

  const shareReceipt = async () => {
    if (!receiptRef.current) return;
    try {
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(receiptRef.current, {
        backgroundColor: null,
        scale: 2,
      });
      canvas.toBlob(async (blob) => {
        if (!blob) return;
        const file = new File([blob], 'PhonixPay-Receipt.png', { type: 'image/png' });
        if (navigator.share && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: 'PhonixPay Receipt',
            text: 'Payment confirmation from PhonixPay',
          });
        } else {
          downloadReceipt();
        }
      });
    } catch (err) {
      console.error('Failed to share receipt:', err);
    }
  };

  if (receipt) {
    const amount = receipt.amount;
    const now = new Date(receipt.date);
    const transactionId = publicReference || receipt.id;
    
    
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="w-full max-w-sm space-y-6 text-center">
          <div ref={receiptRef} className="bg-background p-6 rounded-2xl space-y-6 animate-fade-in relative">
            <HapticButton
              variant="ghost"
              size="icon"
              onClick={() => setHidePrivate(v => !v)}
              className="absolute right-2 top-2 rounded-full h-8 w-8"
              title={hidePrivate ? 'Show details' : 'Hide details'}
            >
              {hidePrivate ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </HapticButton>
            <div className="w-24 h-24 mx-auto rounded-full bg-success flex items-center justify-center shadow-lg animate-scale-in">
              <svg className="w-12 h-12 text-success-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6L9 17l-5-5" />
              </svg>
            </div>
            
            <div className="space-y-1 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
              <h1 className="text-2xl font-bold text-foreground">Transfer Successful</h1>
              <p className="text-muted-foreground">Your money has been sent</p>
            </div>

            <div className="glass-card rounded-2xl p-6 space-y-4 text-left animate-fade-in-up" style={{ animationDelay: '0.2s' }}>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Amount</span>
                <span className={`font-semibold text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>{formatNumberWithCommas(amount)} CRS</span>
              </div>
              
              {receipt.total&&<div className="flex justify-between"><span className="text-muted-foreground">Total debit</span><span className={hidePrivate?'blur-md select-none':''}>{formatCRS(receipt.total)} CRS</span></div>}
              {receipt.net&&<div className="flex justify-between"><span className="text-muted-foreground">Recipient receives</span><span className={hidePrivate?'blur-md select-none':''}>{formatCRS(receipt.net)} CRS</span></div>}
              <div className="flex justify-between">
                <span className="text-muted-foreground">To</span>
                <span className={`font-semibold text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>{receipt.recipient}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Date</span>
                <span className={`font-semibold text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>{now.toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Time</span>
                <span className={`font-semibold text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>{now.toLocaleTimeString()}</span>
              </div>
              <div className="border-t border-border pt-4 flex items-start justify-between gap-3">
                <span className="text-muted-foreground shrink-0">Transaction ID</span>
                <span className="min-w-0 font-mono text-xs text-right text-foreground break-all">{transactionId}</span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <PhonixLogo size="md" />
              <span className="text-sm font-semibold text-muted-foreground">PhonixPay</span>
            </div>
          </div>

          <div className="flex gap-3 animate-fade-in-up" style={{ animationDelay: '0.3s' }}>
            <HapticButton 
              variant="outline"
              className="flex-1 h-12 rounded-xl glass-card gap-2"
              onClick={downloadReceipt}
              disabled={isDownloading}
            >
              <Download className="w-5 h-5" />
              Save
            </HapticButton>
            <HapticButton 
              variant="outline"
              className="flex-1 h-12 rounded-xl glass-card gap-2"
              onClick={shareReceipt}
            >
              <Share2 className="w-5 h-5" />
              Share
            </HapticButton>
          </div>



          <HapticButton 
            className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold animate-fade-in-up" 
            style={{ animationDelay: '0.4s' }}
            onClick={() => navigate('/home')}
          >
            Done
          </HapticButton>
        </div>

      </div>
    );
  }

  return (
    <div className="p-4 md:p-8">
      <div className="max-w-lg mx-auto space-y-8">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-foreground">Transfer</h1>
          <div className="flex items-center gap-2">
            <HapticButton 
              variant="ghost" 
              size="icon" 
              onClick={() => setShowCodeInput(true)} disabled={busy} 
              className="rounded-full"
              title="Enter Code"
            >
              <Hash className="w-5 h-5" />
            </HapticButton>
            <HapticButton 
              variant="ghost" 
              size="icon" 
              onClick={() => setShowScanner(true)} disabled={busy} 
              className="rounded-full"
              title="Scan QR Code"
            >
              <ScanLine className="w-5 h-5" />
            </HapticButton>
          </div>
        </div>

        {notice&&<p role="status" className="text-sm text-destructive">{notice}</p>}
        {pending&&<div className="glass-card rounded-xl p-4 space-y-2"><p>Pending: {pending.label}</p><HapticButton disabled={busy} onClick={retry}>Retry same request</HapticButton></div>}
        <div className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="recipient" className="text-sm font-medium">Recipient Username</Label>
            <div className="relative">
              <Input
                id="recipient"
                name="recipient"
                placeholder="Enter username"
                value={formData.recipient}
                onChange={handleRecipientChange} disabled={busy}
                className={`h-12 rounded-xl pr-10 ${recipientStatus === 'not_found' ? 'border-destructive' : recipientStatus === 'found' ? 'border-green-500' : ''}`}
              />
              <div className="absolute right-3 top-1/2 -translate-y-1/2">
                {recipientStatus === 'checking' && <Loader2 className="w-5 h-5 text-muted-foreground animate-spin" />}
                {recipientStatus === 'found' && <CheckCircle2 className="w-5 h-5 text-green-500" />}
                {recipientStatus === 'not_found' && <XCircle className="w-5 h-5 text-destructive" />}
              </div>
            </div>
            {recipientStatus === 'not_found' && (
              <p className="text-sm text-destructive">
                {user && formData.recipient.trim().toLowerCase() === user.username?.toLowerCase()
                  ? "You can't send money to yourself."
                  : 'Username not found. Please check and try again.'}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="amount" className="text-sm font-medium">Amount</Label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-medium" >₡</span>
              <Input
                id="amount"
                name="amount"
                type="text"
                inputMode="text"
                placeholder="0.00 or 1M"
                className={`pl-8 pr-10 h-12 rounded-xl text-lg font-semibold ${amountStatus==='found'?'border-green-500':amountStatus==='not_found'?'border-destructive':''}`}
                value={formData.amount}
                onChange={handleAmountChange} disabled={busy}
              />
              <div className="absolute right-3 top-1/2 -translate-y-1/2">{amountStatus==='checking'&&<Loader2 className="w-5 h-5 text-muted-foreground animate-spin"/>}{amountStatus==='found'&&<CheckCircle2 className="w-5 h-5 text-green-500"/>}{amountStatus==='not_found'&&<XCircle className="w-5 h-5 text-destructive"/>}</div>
            </div>
            {validationError&&<p role="status" className="text-xs text-muted-foreground">Validation unavailable. Edit the recipient or amount to retry.</p>}
            {amountStatus==='not_found'&&<p className="text-sm text-destructive">{insufficientFunds?'Insufficient funds including applicable fees.':'Enter a supported amount for this recipient.'}</p>}
            <p className={`text-sm ${insufficientFunds ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
              Available: <CompactAmount value={user.balance}/>
            </p>
            {amountValid && <p className="text-xs text-muted-foreground">Amount entered: {formatExactCRS(raw)} CRS. You can enter 1K, 1M or 2.5M.</p>}
            {isFormValid && <p className="text-xs text-muted-foreground">Review the exact tax, tariff and recipient amount on the next screen.</p>}
          </div>

          <HapticButton
            className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold"
            disabled={!isFormValid||busy||!!pending}
            onClick={handleSubmit}
          >
            {busy?"Processing…":"Continue"}
          </HapticButton>
        </div>
      </div>

      <Dialog open={review} onOpenChange={setReview}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>Confirm transfer</DialogTitle></DialogHeader>{quote && <>
        <p>To <strong>@{quote.recipient || quote.username}</strong> · from your available wallet balance</p>
        <div className="glass-card rounded-2xl p-4 space-y-2 text-sm">{[['Base transfer', quote.amount_crs], ['Tax withheld from recipient', quote.tax_crs], ['Tariff added to sender (' + tariffPercent + '%)', quote.tariff_crs], ["Your total debit", quote.total_crs], ['Recipient receives', quote.net_crs]].map(([label, value]) => <div key={label} className="flex justify-between gap-2"><span className="text-muted-foreground">{label}</span><span className="font-semibold text-right break-words">{formatExactCRS(value)} CRS</span></div>)}</div>
        <p className="text-xs text-muted-foreground">{quote.sender_region} → {quote.recipient_region}. Taxes and tariffs go to PhonixPayTaxes. Quote expires at {new Date(quote.expires_at).toLocaleTimeString()}.</p>
        {highFee && <div className="rounded-xl border border-amber-500 p-3 space-y-2 text-sm"><p className="font-semibold">High tariff: the added tariff is at least 100% of the base transfer.</p><p>Your wallet will be charged {formatExactCRS(quote.total_crs)} CRS. @{quote.recipient || quote.username} receives {formatExactCRS(quote.net_crs)} CRS.</p><label className="flex gap-2 items-start"><input type="checkbox" className="mt-1" checked={highFeeAccepted} onChange={event => setHighFeeAccepted(event.target.checked)}/>I have reviewed this total debit and recipient amount.</label></div>}
        <HapticButton className="gradient-primary w-full" disabled={busy || (highFee && !highFeeAccepted)} onClick={send}>Confirm transfer · {formatExactCRS(quote.total_crs)} CRS</HapticButton>
      </>}</DialogContent></Dialog>
      {/* Transfer Code Input Dialog */}
      <Dialog open={showCodeInput} onOpenChange={setShowCodeInput}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Enter Transfer Code</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="transferCode">Transfer Code</Label>
              <Input
                id="transferCode"
                placeholder="e.g., USERNAME or USERNAME:100"
                value={transferCode}
                onChange={(e) => {
                  setTransferCode(e.target.value.toUpperCase());
                  setCodeError('');
                }}
                className="h-12 rounded-xl font-mono text-center text-lg tracking-wider"
              />
              {codeError && (
                <p className="text-sm text-destructive">{codeError}</p>
              )}
              <p className="text-xs text-muted-foreground">
                Format: USERNAME or USERNAME:AMOUNT
              </p>
            </div>
            <div className="flex gap-3">
              <HapticButton
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => {
                  setShowCodeInput(false);
                  setTransferCode('');
                  setCodeError('');
                }}
              >
                Cancel
              </HapticButton>
              <HapticButton
                className="flex-1 h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold"
                onClick={handleCodeSubmit}
              >
                Apply
              </HapticButton>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
export default Transfer;
