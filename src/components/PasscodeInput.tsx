import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Delete } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';


interface PasscodeInputProps {
  onComplete: (passcode: string) => void;
  onCancel: () => void;
  title?: string;
  subtitle?: string;
  isVerifying?: boolean;
  error?: string;
}

const PasscodeInput = ({ 
  onComplete, 
  onCancel, 
  title = 'Enter Passcode',
  subtitle = 'Enter your 4-digit passcode',
  isVerifying = false,
  error
}: PasscodeInputProps) => {
  const [passcode, setPasscode] = useState<string[]>([]);
  const [shake, setShake] = useState(false);

  useEffect(() => {
    if (error) {
      setShake(true);
      triggerHaptic('error');
      setTimeout(() => {
        setShake(false);
        setPasscode([]);
      }, 500);
    }
  }, [error]);

  useEffect(() => {
    if (passcode.length === 4) {
      triggerHaptic('success');
      onComplete(passcode.join(''));
    }
  }, [passcode, onComplete]);

  const handleNumberPress = (num: string) => {
    if (passcode.length < 4) {
      triggerHaptic('light');
      setPasscode(prev => [...prev, num]);
    }
  };

  const handleDelete = () => {
    if (passcode.length > 0) {
      triggerHaptic('light');
      setPasscode(prev => prev.slice(0, -1));
    }
  };

  const numbers = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'delete'];

  return createPortal(
    <div className="fixed inset-0 bg-background z-50 flex flex-col items-center justify-center p-6">

      {/* Close button */}
      <HapticButton
        variant="ghost"
        size="icon"
        onClick={onCancel}
        className="absolute top-4 right-4 rounded-full"
      >
        <X className="w-5 h-5" />
      </HapticButton>

      {/* Title */}
      <div className="text-center mb-12">
        <h2 className="text-2xl font-bold text-foreground mb-2">{title}</h2>
        <p className="text-muted-foreground">{subtitle}</p>
        {error && (
          <p className="text-destructive mt-2 text-sm font-medium">{error}</p>
        )}
      </div>

      {/* Passcode dots */}
      <div className={`flex gap-4 mb-12 ${shake ? 'animate-shake' : ''}`}>
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className={`w-4 h-4 rounded-full border-2 transition-all duration-200 ${
              index < passcode.length
                ? 'bg-primary border-primary scale-110'
                : 'border-muted-foreground/30'
            }`}
          />
        ))}
      </div>

      {/* Number pad */}
      <div className="grid grid-cols-3 gap-4 max-w-xs w-full">
        {numbers.map((num, index) => {
          if (num === '') {
            return <div key={index} />;
          }
          if (num === 'delete') {
            return (
              <HapticButton
                key={index}
                variant="ghost"
                className="h-16 rounded-2xl text-foreground"
                onClick={handleDelete}
                disabled={isVerifying}
              >
                <Delete className="w-6 h-6" />
              </HapticButton>
            );
          }
          return (
            <HapticButton
              key={index}
              variant="ghost"
              className="h-16 rounded-2xl text-2xl font-semibold text-foreground hover:bg-muted"
              onClick={() => handleNumberPress(num)}
              disabled={isVerifying}
            >
              {num}
            </HapticButton>
          );
        })}
      </div>

      {isVerifying && (
        <p className="mt-8 text-muted-foreground animate-pulse">Verifying...</p>
      )}
    </div>,
    document.body
  );
};


export default PasscodeInput;
