import { useState, useEffect, useRef } from 'react';
import { X, Camera, ScanLine } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';

interface QRScannerProps {
  onScan: (data: { recipient: string; amount?: number }) => void;
  onClose: () => void;
}

const QRScanner = ({ onScan, onClose }: QRScannerProps) => {
  const [hasCamera, setHasCamera] = useState(false);
  const [scanning, setScanning] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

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

  const handleScanResult = (data: { recipient: string; amount?: number }) => {
    triggerHaptic('success');
    stopCamera();
    onScan(data);
  };

  const handleManualInput = () => {
    // Demo: simulate scanning a QR code with PhonixPay format
    const demoData = {
      app: 'PhonixPay',
      recipient: 'demo_user',
      amount: 150,
    };
    handleScanResult({ recipient: demoData.recipient, amount: demoData.amount });
  };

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
