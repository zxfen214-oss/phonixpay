import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { triggerHaptic } from '@/lib/haptics';


interface FaceIDAnimationProps {
  onComplete: () => void;
  onSoundTrigger?: () => void;
}

/**
 * Apple Face ID animation using the LottieFiles hosted player.
 * Source: https://lottiefiles.com/free-animation/apple-face-id-g6sYZlc35d
 */
const FaceIDAnimation = ({ onComplete, onSoundTrigger }: FaceIDAnimationProps) => {
  useEffect(() => {
    triggerHaptic('light');

    const haptic = setTimeout(() => {
      triggerHaptic('success');
      onSoundTrigger?.();
    }, 1600);

    const finish = setTimeout(() => {
      onComplete();
    }, 2200);

    return () => {
      clearTimeout(haptic);
      clearTimeout(finish);
    };
  }, [onComplete, onSoundTrigger]);

  return createPortal(
    <div className="fixed inset-0 bg-background/95 backdrop-blur-md z-50 flex flex-col items-center justify-center gap-6">
      <div className="w-56 h-56 rounded-3xl overflow-hidden">
        <iframe
          src="https://lottie.host/embed/g6sYZlc35d/face-id.lottie"
          title="Face ID"
          className="w-full h-full border-0 bg-transparent"
          allow="autoplay"
        />
      </div>
      <p className="text-foreground/80 text-sm font-medium tracking-wide">
        Verifying Face ID...
      </p>
    </div>,
    document.body
  );
};


export default FaceIDAnimation;
