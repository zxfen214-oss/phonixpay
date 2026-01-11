import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Camera, Download, Share2 } from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';
import PhonixLogo from '@/components/PhonixLogo';
import html2canvas from 'html2canvas';

interface QRScannerProps {
  onClose: () => void;
}

interface QRData {
  type?: 'phonixpay';
  app?: string;
  recipient: string;
  amount?: number;
}

const QRScanner = ({ onClose }: QRScannerProps) => {
  const navigate = useNavigate();
  const [hasCamera, setHasCamera] = useState(true);
  const [showSuccess, setShowSuccess] = useState(false);
  const [transactionData, setTransactionData] = useState<{ recipient: string; amount: number } | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const scannerContainerRef = useRef<HTMLDivElement>(null);
  const [transactionId, setTransactionId] = useState<string>('');

  const stopScanner = async () => {
    if (html5QrCodeRef.current) {
      try {
        const state = html5QrCodeRef.current.getState();
        if (state === 2) { // SCANNING state
          await html5QrCodeRef.current.stop();
        }
      } catch (err) {
        console.log('Scanner already stopped');
      }
    }
  };

  useEffect(() => {
    const startScanner = async () => {
      try {
        const html5QrCode = new Html5Qrcode('qr-reader');
        html5QrCodeRef.current = html5QrCode;

        await html5QrCode.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 250, height: 250 },
          },
          (decodedText) => {
            handleScan(decodedText);
          },
          () => {
            // QR code not detected - ignore
          }
        );
        setHasCamera(true);
      } catch (err) {
        console.log('Camera not available:', err);
        setHasCamera(false);
      }
    };

    startScanner();

    return () => {
      stopScanner();
    };
  }, []);

  const handleClose = async () => {
    await stopScanner();
    onClose();
  };

  const handleScan = async (data: string) => {
    try {
      let qrData: QRData;
      
      try {
        qrData = JSON.parse(data);
      } catch {
        // If not JSON, try to parse as simple format "username:amount"
        const parts = data.split(':');
        if (parts.length >= 1) {
          qrData = {
            recipient: parts[0],
            amount: parts.length >= 2 ? parseFloat(parts[1]) : 0
          };
        } else {
          throw new Error('Invalid QR format');
        }
      }

      // Accept both formats: type='phonixpay' or app='PhonixPay'
      const isValidPhonixPay = qrData.type === 'phonixpay' || qrData.app === 'PhonixPay' || qrData.recipient;
      
      if (!isValidPhonixPay || !qrData.recipient) {
        setError('Invalid PhonixPay QR code');
        return;
      }

      await stopScanner();
      // Default to $100 if no amount specified
      const amount = qrData.amount || 100;
      processTransaction({ recipient: qrData.recipient, amount });
    } catch (err) {
      setError('Could not read QR code. Please try again.');
      setTimeout(() => setError(null), 3000);
    }
  };

  const processTransaction = (data: { recipient: string; amount: number }) => {
    triggerHaptic('success');
    const txId = `PX${Date.now().toString().slice(-8)}`;
    setTransactionId(txId);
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
            transactionId: txId,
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

  const handleDemoScan = async () => {
    await stopScanner();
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
      link.download = `PhonixPay-Receipt-${transactionId}.png`;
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
        const file = new File([blob], `PhonixPay-Receipt-${transactionId}.png`, { type: 'image/png' });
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

      {/* Demo button for testing */}
      <div className="p-4 bg-background animate-fade-in">
        <HapticButton
          variant="outline"
          className="w-full h-12 rounded-xl glass-card"
          onClick={handleDemoScan}
        >
          <Camera className="w-5 h-5 mr-2" />
          Simulate Scan (Demo)
        </HapticButton>
      </div>
    </div>
  );
};

export default QRScanner;