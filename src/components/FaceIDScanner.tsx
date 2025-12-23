import { useState, useEffect, useRef, useCallback } from 'react';
import { triggerHaptic } from '@/lib/haptics';

interface FaceIDScannerProps {
  onComplete: () => void;
  onCancel?: () => void;
}

const FaceIDScanner = ({ onComplete, onCancel }: FaceIDScannerProps) => {
  const [phase, setPhase] = useState<'scanning' | 'processing' | 'complete'>('scanning');
  const [scanProgress, setScanProgress] = useState(0);
  const [faceDetected, setFaceDetected] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Stop camera function
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ 
          video: { facingMode: 'user', width: 300, height: 300 } 
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch (err) {
        console.log('Camera not available, using simulation');
      }
    };
    startCamera();

    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (phase === 'scanning') {
      // Simulate face detection after 1 second
      const detectTimeout = setTimeout(() => {
        setFaceDetected(true);
        triggerHaptic('light');
      }, 1000);
      
      // Progress the scan
      const progressInterval = setInterval(() => {
        setScanProgress(prev => {
          if (prev >= 100) {
            clearInterval(progressInterval);
            setPhase('processing');
            triggerHaptic('medium');
            return 100;
          }
          return prev + 2;
        });
      }, 50);

      return () => {
        clearTimeout(detectTimeout);
        clearInterval(progressInterval);
      };
    }
  }, [phase]);

  useEffect(() => {
    if (phase === 'processing') {
      const timer = setTimeout(() => {
        setPhase('complete');
        triggerHaptic('success');
        // Stop camera when complete
        stopCamera();
        setTimeout(onComplete, 800);
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [phase, onComplete, stopCamera]);

  const handleCancel = () => {
    stopCamera();
    onCancel?.();
  };

  return (
    <div className="fixed inset-0 bg-background/95 backdrop-blur-sm z-50 flex items-center justify-center">
      <div className="flex flex-col items-center gap-6 p-8">
        <h2 className="text-xl font-semibold text-foreground">
          {phase === 'scanning' && 'Position your face in the frame'}
          {phase === 'processing' && 'Verifying...'}
          {phase === 'complete' && 'Face ID Verified'}
        </h2>

        {/* Face scanner frame */}
        <div className="relative w-64 h-64">
          {/* Camera feed */}
          <video 
            ref={videoRef} 
            autoPlay 
            playsInline 
            muted 
            className="absolute inset-0 w-full h-full object-cover rounded-full opacity-80"
          />
          
          {/* Fallback gradient if no camera */}
          <div className="absolute inset-0 rounded-full bg-gradient-to-br from-muted to-muted/50" />

          {/* Scanning overlay */}
          <div className={`absolute inset-0 rounded-full border-4 transition-all duration-500 ${
            phase === 'complete' 
              ? 'border-success' 
              : faceDetected 
                ? 'border-primary' 
                : 'border-muted-foreground/30'
          }`}>
            {/* Corner brackets */}
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 100">
              <path 
                d="M25 10 L10 10 L10 25" 
                fill="none" 
                stroke={phase === 'complete' ? 'hsl(var(--success))' : faceDetected ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'}
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path 
                d="M75 10 L90 10 L90 25" 
                fill="none" 
                stroke={phase === 'complete' ? 'hsl(var(--success))' : faceDetected ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'}
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path 
                d="M25 90 L10 90 L10 75" 
                fill="none" 
                stroke={phase === 'complete' ? 'hsl(var(--success))' : faceDetected ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'}
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path 
                d="M75 90 L90 90 L90 75" 
                fill="none" 
                stroke={phase === 'complete' ? 'hsl(var(--success))' : faceDetected ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'}
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>

            {/* Scanning line animation */}
            {phase === 'scanning' && (
              <div 
                className="absolute left-4 right-4 h-0.5 bg-primary/80 animate-pulse"
                style={{ top: `${30 + (scanProgress % 40)}%` }}
              />
            )}

            {/* Rotating circles for processing */}
            {phase === 'processing' && (
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="absolute w-full h-full rounded-full border-2 border-transparent border-t-success animate-spin" />
                <div className="absolute w-[90%] h-[90%] rounded-full border-2 border-transparent border-b-primary animate-spin" style={{ animationDirection: 'reverse', animationDuration: '1.5s' }} />
                <div className="absolute w-[80%] h-[80%] rounded-full border-2 border-transparent border-l-primary/50 animate-spin" style={{ animationDuration: '2s' }} />
              </div>
            )}

            {/* Checkmark for complete */}
            {phase === 'complete' && (
              <div className="absolute inset-0 flex items-center justify-center">
                <svg className="w-20 h-20 text-success" viewBox="0 0 80 80">
                  <path 
                    className="animate-dash"
                    stroke="currentColor" 
                    strokeWidth="5" 
                    fill="none" 
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M 20,40 35,55 60,25"
                    style={{
                      strokeDasharray: 60,
                      strokeDashoffset: 0,
                    }}
                  />
                </svg>
              </div>
            )}
          </div>

          {/* Face guide dots */}
          {phase === 'scanning' && faceDetected && (
            <div className="absolute inset-0 pointer-events-none">
              <div className="absolute top-[30%] left-[35%] w-2 h-2 rounded-full bg-primary animate-pulse" />
              <div className="absolute top-[30%] right-[35%] w-2 h-2 rounded-full bg-primary animate-pulse" />
              <div className="absolute top-[50%] left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
              <div className="absolute top-[65%] left-1/2 -translate-x-1/2 w-8 h-1 rounded-full bg-primary animate-pulse" />
            </div>
          )}
        </div>

        {/* Progress indicator */}
        {phase === 'scanning' && (
          <div className="w-64 h-1 bg-muted rounded-full overflow-hidden">
            <div 
              className="h-full bg-primary transition-all duration-100 ease-out"
              style={{ width: `${scanProgress}%` }}
            />
          </div>
        )}

        <p className="text-sm text-muted-foreground text-center max-w-xs">
          {phase === 'scanning' && (faceDetected ? 'Face detected. Hold still...' : 'Looking for face...')}
          {phase === 'processing' && 'Analyzing facial features...'}
          {phase === 'complete' && 'Identity confirmed'}
        </p>

        {onCancel && phase === 'scanning' && (
          <button 
            onClick={handleCancel}
            className="text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
};

export default FaceIDScanner;
