import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Camera, ScanLine, Download, Share2 } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';
import PhonixLogo from '@/components/PhonixLogo';
import html2canvas from 'html2canvas';

interface QRScannerProps {
  onClose: () => void;
}

const QRScanner = ({ onClose }: QRScannerProps) => {
  const navigate = useNavigate();
  const [hasCamera, setHasCamera] = useState(false);
  const [scanning, setScanning] = useState(true);
  const [showSuccess, setShowSuccess] = useState(false);
  const [transactionData, setTransactionData] = useState<{ recipient: string; amount: number } | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const receiptRef = useRef<HTMLDivElement>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: 640, height: 480 }
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setHasCamera(true);
        }
      } catch (err) {
        console.log('Camera not available');
        setHasCamera(false);
      }
    };
    startCamera();

    return () => {
      stopCamera();
    };
  }, []);

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  const processTransaction = (data: { recipient: string; amount: number }) => {
    triggerHaptic('success');
    stopCamera();
    setScanning(false);
    setTransactionData(data);
    
    // Update user balance in localStorage
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (storedUser) {
      const user = JSON.parse(storedUser);
      const updatedUser = {
        ...user,
        balance: user.balance - data.amount,
        transactions: [
          {
            id: Date.now(),
            type: 'sent',
            recipient: data.recipient,
            amount: data.amount,
            date: new Date().toISOString(),
          },
          ...(user.transactions || [])
        ]
      };
      localStorage.setItem('phoenixpay_user', JSON.stringify(updatedUser));
    }
    
    setShowSuccess(true);
  };

  const handleManualInput = () => {
    // Demo: simulate scanning a QR code with PhonixPay format
    const demoData = {
      recipient: 'demo_user',
      amount: 150,
    };
    processTransaction(demoData);
  };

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

  if (showSuccess && transactionData) {
    const now = new Date();
    const transactionId = `PX${Date.now().toString().slice(-8)}`;

    return (
      <div className="fixed inset-0 bg-background z-50 flex items-center justify-center p-4 animate-fade-in">
        <div className="w-full max-w-sm space-y-6 text-center">
          <div ref={receiptRef} className="bg-background p-6 rounded-2xl space-y-6 animate-fade-in">
            <div className="w-24 h-24 mx-auto rounded-full bg-success flex items-center justify-center shadow-lg animate-scale-in">
              <svg className="w-12 h-12 text-success-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6L9 17l-5-5" />
              </svg>
            </div>
            
            <div className="space-y-1 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
              <h1 className="text-2xl font-bold text-foreground">Transaction Successful</h1>
              <p className="text-muted-foreground">Your payment has been processed</p>
            </div>

            <div className="glass-card rounded-2xl p-6 space-y-4 text-left animate-fade-in-up" style={{ animationDelay: '0.2s' }}>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Amount</span>
                <span className="font-semibold text-foreground">${transactionData.amount.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">To</span>
                <span className="font-semibold text-foreground">{transactionData.recipient}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Date</span>
                <span className="font-semibold text-foreground">{now.toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Time</span>
                <span className="font-semibold text-foreground">{now.toLocaleTimeString()}</span>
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
    <div className="fixed inset-0 bg-background z-50 flex flex-col animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between p-4 bg-background/80 backdrop-blur-sm">
        <h2 className="text-lg font-semibold text-foreground">Scan QR Code</h2>
        <HapticButton variant="ghost" size="icon" onClick={handleClose} className="rounded-full">
          <X className="w-5 h-5" />
        </HapticButton>
      </div>

      {/* Scanner Area */}
      <div className="flex-1 relative flex items-center justify-center bg-black">
        {hasCamera ? (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="absolute inset-0 w-full h-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" />
          </>
        ) : (
          <div className="flex flex-col items-center gap-4 text-white animate-fade-in">
            <Camera className="w-16 h-16 opacity-50" />
            <p className="text-sm opacity-75">Camera not available</p>
          </div>
        )}

        {/* Scanning Frame */}
        <div className="relative w-64 h-64 z-10">
          {/* Corner brackets */}
          <div className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-primary rounded-tl-lg" />
          <div className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-primary rounded-tr-lg" />
          <div className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-primary rounded-bl-lg" />
          <div className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-primary rounded-br-lg" />

          {/* Scanning line animation */}
          {scanning && (
            <div className="absolute left-2 right-2 h-0.5 bg-primary animate-scan-line" />
          )}
        </div>

        {/* Overlay text */}
        <div className="absolute bottom-8 left-0 right-0 text-center">
          <p className="text-white text-sm font-medium bg-black/50 py-2 px-4 rounded-full inline-block">
            Point camera at PhonixPay QR code
          </p>
        </div>
      </div>

      {/* Demo button for testing */}
      <div className="p-4 bg-background animate-fade-in">
        <HapticButton
          variant="outline"
          className="w-full h-12 rounded-xl glass-card"
          onClick={handleManualInput}
        >
          <ScanLine className="w-5 h-5 mr-2" />
          Simulate Scan (Demo)
        </HapticButton>
      </div>
    </div>
  );
};

export default QRScanner;
