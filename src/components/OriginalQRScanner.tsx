import {useState,useEffect,useRef} from "react";
import {X,Camera} from "lucide-react";
import {Html5Qrcode} from "html5-qrcode";
import {HapticButton} from "@/components/HapticButton";
const OriginalQRScanner=({onClose,onScan}:{onClose:()=>void;onScan:(recipient:string,amount:string)=>void})=>{
const [hasCamera,setHasCamera]=useState(true);const [error,setError]=useState<string|null>(null);const scannerContainerRef=useRef<HTMLDivElement>(null);const qr=useRef<Html5Qrcode|null>(null);const handled=useRef(false);
async function stop(){try{if(qr.current?.isScanning)await qr.current.stop();}catch{}}
const handleClose=async()=>{handled.current=true;await stop();onClose();};
useEffect(()=>{let active=true;const scanner=new Html5Qrcode("qr-reader");qr.current=scanner;scanner.start({facingMode:"environment"},{fps:10,qrbox:{width:250,height:250}},async text=>{
 if(!active||handled.current)return;
 try{const d=JSON.parse(text);const r=String(d.recipient||"");const a=d.amount===undefined?"":String(d.amount);
 if(!(d.app==="PhonixPay"||d.type==="phonixpay")||!/^@?[A-Za-z0-9_.-]{3,32}$/.test(r)||a&&!/^\d{1,22}(\.\d{1,2})?$/.test(a))throw Error();
 handled.current=true;await stop();if(active)onScan(r,a);
 }catch{setError("Invalid PhonixPay QR code");}
 },()=>{}).then(()=>{if(!active)void stop();}).catch(()=>{if(active)setHasCamera(false);});return()=>{active=false;void stop();};},[]);
  return (
    <div className="fixed inset-0 bg-background z-50 flex flex-col animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between p-4 bg-background/80 backdrop-blur-sm">
        <h2 className="text-lg font-semibold text-foreground">Scan QR Code</h2>
        <HapticButton variant="ghost" size="icon" onClick={handleClose} className="rounded-full">
          <X className="w-5 h-5" />
        </HapticButton>
      </div>

      {/* Scanner Area */}
      <div className="flex-1 relative flex items-center justify-center bg-black overflow-hidden" ref={scannerContainerRef}>
        <div id="qr-reader" className="w-full h-full" />
        
        {!hasCamera && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-white animate-fade-in bg-black">
            <Camera className="w-16 h-16 opacity-50" />
            <p className="text-sm opacity-75">Camera not available</p>
          </div>
        )}

        {/* Error message */}
        {error && (
          <div className="absolute top-4 left-4 right-4 bg-destructive text-destructive-foreground p-3 rounded-lg text-center text-sm">
            {error}
          </div>
        )}

        {/* Overlay text */}
        <div className="absolute bottom-8 left-0 right-0 text-center pointer-events-none">
          <p className="text-white text-sm font-medium bg-black/50 py-2 px-4 rounded-full inline-block">
            Point camera at PhonixPay QR code
          </p>
        </div>
      </div>

    </div>
  );
};

export default OriginalQRScanner;