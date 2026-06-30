import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Fingerprint, KeyRound, X } from 'lucide-react';

import { HapticButton } from '@/components/HapticButton';
import FaceIDAnimation from '@/components/FaceIDAnimation';
import PasscodeInput from '@/components/PasscodeInput';

interface VerificationSelectorProps {
  onComplete: () => void;
  onCancel: () => void;
  onSoundTrigger?: () => void;
  userPasscode?: string;
  verificationMethod?: 'faceid' | 'passcode';
}

const VerificationSelector = ({ 
  onComplete, 
  onCancel, 
  onSoundTrigger,
  userPasscode,
  verificationMethod = 'faceid'
}: VerificationSelectorProps) => {
  const [method, setMethod] = useState<'select' | 'faceid' | 'passcode'>(
    verificationMethod === 'passcode' && userPasscode ? 'passcode' : 'select'
  );
  const [passcodeError, setPasscodeError] = useState<string>();

  const handlePasscodeComplete = (enteredPasscode: string) => {
    if (userPasscode && enteredPasscode === userPasscode) {
      onSoundTrigger?.();
      setTimeout(onComplete, 300);
    } else {
      setPasscodeError('Incorrect passcode');
    }
  };

  const handleFaceIDComplete = () => {
    onComplete();
  };

  if (method === 'faceid') {
    return <FaceIDAnimation onComplete={handleFaceIDComplete} onSoundTrigger={onSoundTrigger} />;
  }

  if (method === 'passcode') {
    return (
      <PasscodeInput
        onComplete={handlePasscodeComplete}
        onCancel={() => setMethod('select')}
        title="Verify Payment"
        subtitle="Enter your 4-digit passcode"
        error={passcodeError}
      />
    );
  }

  return createPortal(
    <div className="fixed inset-0 bg-background/95 backdrop-blur-sm z-50 flex items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-8 relative">
        {/* Close button */}
        <HapticButton
          variant="ghost"
          size="icon"
          onClick={onCancel}
          className="absolute -top-2 right-0 rounded-full"
        >
          <X className="w-5 h-5" />
        </HapticButton>

        {/* Title */}
        <div className="text-center">
          <h2 className="text-2xl font-bold text-foreground mb-2">Verify Payment</h2>
          <p className="text-muted-foreground">Choose verification method</p>
        </div>

        {/* Options */}
        <div className="space-y-4">
          <HapticButton
            variant="outline"
            className="w-full h-20 rounded-2xl glass-card flex items-center justify-start gap-4 px-6"
            onClick={() => setMethod('faceid')}
          >
            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
              <Fingerprint className="w-6 h-6 text-primary" />
            </div>
            <div className="text-left">
              <p className="font-semibold text-foreground">Face ID</p>
              <p className="text-sm text-muted-foreground">Verify with facial recognition</p>
            </div>
          </HapticButton>

          <HapticButton
            variant="outline"
            className="w-full h-20 rounded-2xl glass-card flex items-center justify-start gap-4 px-6"
            onClick={() => setMethod('passcode')}
            disabled={!userPasscode}
          >
            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
              <KeyRound className="w-6 h-6 text-primary" />
            </div>
            <div className="text-left">
              <p className="font-semibold text-foreground">Passcode</p>
              <p className="text-sm text-muted-foreground">
                {userPasscode ? 'Enter 4-digit passcode' : 'Set up passcode in settings'}
              </p>
            </div>
          </HapticButton>
        </div>

        <HapticButton
          variant="ghost"
          className="w-full"
          onClick={onCancel}
        >
          Cancel
        </HapticButton>
      </div>
    </div>,
    document.body
  );
};


export default VerificationSelector;
