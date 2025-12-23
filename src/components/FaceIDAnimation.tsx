import { useEffect, useState } from 'react';
import { triggerHaptic } from '@/lib/haptics';

interface FaceIDAnimationProps {
  onComplete: () => void;
  onSoundTrigger?: () => void;
}

const FaceIDAnimation = ({ onComplete, onSoundTrigger }: FaceIDAnimationProps) => {
  const [phase, setPhase] = useState<'scanning' | 'completed'>('scanning');

  useEffect(() => {
    // Trigger haptic when starting
    triggerHaptic('light');

    // Haptic feedback before animation completes
    const hapticTimer = setTimeout(() => {
      triggerHaptic('success');
      onSoundTrigger?.();
    }, 1400);

    // Show completed state
    const completeTimer = setTimeout(() => {
      setPhase('completed');
    }, 1000);

    // Finish and call onComplete
    const finishTimer = setTimeout(() => {
      onComplete();
    }, 1800);

    return () => {
      clearTimeout(hapticTimer);
      clearTimeout(completeTimer);
      clearTimeout(finishTimer);
    };
  }, [onComplete, onSoundTrigger]);

  return (
    <div className="fixed inset-0 bg-background/95 backdrop-blur-md z-50 flex flex-col items-center justify-center gap-6">
      <div className="w-24 h-24 relative" style={{ perspective: '200px' }}>
        {/* Face ID Icon - blue themed */}
        <svg 
          className={`absolute inset-0 w-full h-full z-10 transition-all duration-500 ${
            phase === 'scanning' ? 'opacity-0 scale-110' : 'opacity-0'
          }`}
          viewBox="0 0 30 30"
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12.062 20c.688.5 1.688 1 2.938 1s2.25-.5 2.938-1" />
          <path d="M20 12v2" />
          <path d="M10 12v2" />
          <path d="M15 12v4a1 1 0 0 1-1 1" />
          <path d="M26 9V6a2 2 0 0 0-2-2h-3" />
          <path d="M9 4H6a2 2 0 0 0-2 2v3" />
          <path d="M21 26h3a2 2 0 0 0 2-2v-3" />
          <path d="M4 21v3a2 2 0 0 0 2 2h3" />
        </svg>

        {/* Scanning rings - smooth 3D rotation */}
        {phase === 'scanning' && (
          <>
            <div 
              className="absolute inset-0 rounded-full animate-rotate-ring"
              style={{ 
                border: '4px solid hsl(var(--primary) / 0.4)',
                transformStyle: 'preserve-3d',
              }}
            />
            <div 
              className="absolute inset-0 rounded-full animate-rotate-ring"
              style={{ 
                border: '4px solid hsl(var(--primary) / 0.6)',
                transformStyle: 'preserve-3d',
                animationDelay: '0.15s',
              }}
            />
            <div 
              className="absolute inset-0 rounded-full animate-rotate-ring"
              style={{ 
                border: '4px solid hsl(var(--primary))',
                transformStyle: 'preserve-3d',
                animationDelay: '0.3s',
              }}
            />
          </>
        )}

        {/* Completed state - ring with checkmark */}
        {phase === 'completed' && (
          <>
            <div 
              className="absolute inset-0 rounded-full transition-all duration-300 animate-pulse-glow"
              style={{ 
                border: '4px solid hsl(var(--primary))',
              }}
            />
            <svg 
              className="absolute inset-0 w-full h-full z-10"
              viewBox="0 0 80 80"
            >
              <path 
                className="animate-dash"
                stroke="hsl(var(--primary))"
                strokeWidth="5"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M 25,42 35,52 58,28"
                style={{
                  strokeDasharray: 49.5,
                  strokeDashoffset: 49.5,
                }}
              />
            </svg>
          </>
        )}
      </div>

      <p className="text-muted-foreground text-sm font-medium">
        {phase === 'scanning' ? 'Verifying Face ID...' : 'Verified'}
      </p>
    </div>
  );
};

export default FaceIDAnimation;
