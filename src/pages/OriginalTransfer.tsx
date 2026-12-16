import {useState,useRef,useEffect} from "react";
import {useNavigate,useSearchParams} from "react-router-dom";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {ArrowLeft,Download,Share2,ScanLine,Hash,Loader2,CheckCircle2,XCircle,Eye,EyeOff} from "lucide-react";
import PhonixLogo from "@/components/PhonixLogo";
import {HapticButton} from "@/components/HapticButton";
import {formatNumberWithCommas} from "@/lib/formatNumber";
import {Dialog,DialogContent,DialogHeader,DialogTitle} from "@/components/ui/dialog";
import html2canvas from "html2canvas";
import {runOperation,pendingOperation} from "@/lib/freshOperations";
import OriginalQRScanner from "@/components/OriginalQRScanner";
const Transfer=({user,userId,onCommitted}:{user:{username:string;balance:string};userId:string;onCommitted:()=>void})=>{
 const navigate=useNavigate();const [searchParams]=useSearchParams();
 const [formData,setFormData]=useState({recipient:searchParams.get("to")||"",amount:searchParams.get("amount")||""});
 const [busy,setBusy]=useState(false);const lock=useRef(false);
 const [notice,setNotice]=useState("");const [review,setReview]=useState(false);
 const [pending,setPending]=useState(()=>pendingOperation(userId));
 const [showScanner,setShowScanner]=useState(false);const [showCodeInput,setShowCodeInput]=useState(false);const [transferCode,setTransferCode]=useState("");const [codeError,setCodeError]=useState("");
 const [receipt,setReceipt]=useState<{id:string;amount:string;recipient:string;date:string}|null>(null);
 const receiptRef=useRef<HTMLDivElement>(null);const [isDownloading,setIsDownloading]=useState(false);const [hidePrivate,setHidePrivate]=useState(false);
 const recipientStatus=formData.recipient.trim().toLowerCase().replace(/^@/,"")===user.username.toLowerCase()?"not_found":"idle";
 const raw=formData.amount.replace(/,/g,"");const numericAmount=Number(raw);const insufficientFunds=false;
 const isFormValid=/^@?[A-Za-z0-9_.-]{3,32}$/.test(formData.recipient.trim())&&recipientStatus!=="not_found"&&/^\d{1,22}(\.\d{1,2})?$/.test(raw)&&/[1-9]/.test(raw);
 function handleRecipientChange(e:React.ChangeEvent<HTMLInputElement>){setFormData(v=>({...v,recipient:e.target.value}));}
 function handleAmountChange(e:React.ChangeEvent<HTMLInputElement>){const v=e.target.value.replace(/,/g,"");if(/^\d{0,22}(\.\d{0,2})?$/.test(v))setFormData(f=>({...f,amount:formatNumberWithCommas(v)}));}
 function handleSubmit(){if(isFormValid&&!busy&&!pending)setReview(true);}
 function handleCodeSubmit(){const [recipient,amount="",...extra]=transferCode.trim().split(":");if(extra.length||!/^@?[A-Za-z0-9_.-]{3,32}$/.test(recipient)||amount&&!/^\d{1,22}(\.\d{1,2})?$/.test(amount)){setCodeError("Invalid transfer code");return;}setFormData({recipient,amount});setShowCodeInput(false);setTransferCode("");}
 async function perform(retryMode=false){
 if(lock.current)return;lock.current=true;setBusy(true);setReview(false);setNotice("");
 const p=pendingOperation(userId);const target=retryMode?p?.args.p_username:formData.recipient.trim();const amt=retryMode?p?.args.p_amount:raw;
 try{const r=await runOperation(userId,"phonix_transfer_crs",{p_username:formData.recipient.trim(),p_amount:raw},"Send "+raw+" CRS",retryMode);
 if(r.kind==="transfer"&&target&&amt)setReceipt({id:r.request_id,amount:r.amount_crs,recipient:String(target),date:new Date().toISOString()});else setNotice("Pending operation completed.");
 onCommitted();}catch(e){setNotice(e instanceof Error?e.message:"Unable to complete transfer");}finally{setPending(pendingOperation(userId));setBusy(false);lock.current=false;}
 }
 const send=()=>perform();const retry=()=>perform(true);
 if(showScanner)return <OriginalQRScanner onClose={()=>setShowScanner(false)} onScan={(recipient,amount)=>{setFormData({recipient,amount});setShowScanner(false);}}/>;
  const downloadReceipt = async () => {
    if (!receiptRef.current) return;
    setIsDownloading(true);
    try {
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
    const transactionId = receipt.id;
    
    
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
              <div className="border-t border-border pt-4 flex justify-between">
                <span className="text-muted-foreground">Transaction ID</span>
                <span className="font-mono text-sm text-foreground">{transactionId}</span>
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
                inputMode="decimal"
                placeholder="0.00"
                className="pl-8 h-12 rounded-xl text-lg font-semibold"
                value={formData.amount}
                onChange={handleAmountChange} disabled={busy}
              />
            </div>
            <p className={`text-sm ${insufficientFunds ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
              {'Available: '+formatNumberWithCommas(user.balance)+' CRS'}
            </p>
            {isFormValid && <div className="glass-card rounded-2xl p-4 space-y-2 text-sm"><div className="flex justify-between"><span className="text-muted-foreground">Total Tax</span><span>0% (preview)</span></div><div className="flex justify-between"><span className="text-muted-foreground">Recipient receives</span><span className="font-semibold">{formData.amount} CRS</span></div></div>}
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

      <Dialog open={review} onOpenChange={setReview}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>Confirm transfer</DialogTitle></DialogHeader><p>Send {formData.amount} CRS to {formData.recipient}?</p><HapticButton className="gradient-primary w-full" disabled={busy} onClick={send}>Confirm</HapticButton></DialogContent></Dialog>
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
