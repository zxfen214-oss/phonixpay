import { useEffect, useState, useCallback } from 'react';

interface FaceIDAnimationProps {
  onComplete: () => void;
  onSoundTrigger?: () => void;
}

const FaceIDAnimation = ({ onComplete, onSoundTrigger }: FaceIDAnimationProps) => {
  const [phase, setPhase] = useState<'active' | 'completed'>('active');

  useEffect(() => {
    // Play sound 0.2 seconds before animation completes (at 1.4s instead of 1.6s)
    const soundTimer = setTimeout(() => {
      onSoundTrigger?.();
    }, 1400);

    const completeTimer = setTimeout(() => {
      setPhase('completed');
    }, 800);

    const finishTimer = setTimeout(() => {
      onComplete();
    }, 1600);

    return () => {
      clearTimeout(soundTimer);
      clearTimeout(completeTimer);
      clearTimeout(finishTimer);
    };
  }, [onComplete, onSoundTrigger]);

  return (
    <div className="fixed inset-0 bg-muted/90 backdrop-blur-sm z-50 flex items-center justify-center">
      <div className="w-20 h-20 relative">
        {/* Face ID Icon - blue themed */}
        <svg 
          className={`absolute inset-0 w-full h-full z-10 transition-all duration-500 ${phase === 'active' ? 'opacity-0 scale-125' : 'opacity-100 scale-100'}`}
          viewBox="0 0 30 30"
          fill="none"
          stroke="#0aaaf7"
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

        {/* Blue rotating rings */}
        <div 
          className={`absolute inset-0 rounded-full box-border transition-opacity duration-300 ${phase === 'active' ? 'opacity-100' : 'opacity-0'}`}
          style={{ 
            border: '5px solid #6fd1ff',
            animation: phase === 'active' ? 'rotateRing 1s linear forwards' : 'none',
          }}
        />
        <div 
          className={`absolute inset-0 rounded-full box-border transition-opacity duration-300 ${phase === 'active' ? 'opacity-100' : 'opacity-0'}`}
          style={{ 
            border: '5px solid #3fc0ff',
            animation: phase === 'active' ? 'rotateRing 1s linear forwards 0.15s' : 'none',
          }}
        />
        <div 
          className={`absolute inset-0 rounded-full box-border transition-opacity duration-300 ${phase === 'active' ? 'opacity-100' : 'opacity-0'}`}
          style={{ 
            border: '5px solid #0aaaf7',
            animation: phase === 'active' ? 'rotateRing 1s linear forwards 0.3s' : 'none',
          }}
        />

        {/* Tick ring and mark - shown on complete */}
        <div 
          className={`absolute inset-0 rounded-full box-border transition-opacity duration-300 ${phase === 'completed' ? 'opacity-100' : 'opacity-0'}`}
          style={{ 
            border: '5px solid #3fc0ff',
          }}
        />
        <svg 
          className={`absolute inset-0 w-full h-full z-10 transition-opacity duration-300 ${phase === 'completed' ? 'opacity-100' : 'opacity-0'}`}
          viewBox="0 0 80 80"
        >
          <path 
            className={phase === 'completed' ? 'animate-[dash_0.3s_linear_forwards]' : ''}
            stroke="#0aaaf7"
            strokeWidth="5"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M 25,45 35,55 60,30"
            style={{
              strokeDasharray: 49.5,
              strokeDashoffset: phase === 'completed' ? 0 : 49.5,
            }}
          />
        </svg>
      </div>

      <style>{`
        @keyframes rotateRing {
          0% { transform: rotateX(0deg) rotateY(0deg); opacity: 0.5; }
          50% { opacity: 0.7; }
          100% { transform: rotateX(360deg) rotateY(360deg); opacity: 0; }
        }
      `}</style>
    </div>
  );
};

export default FaceIDAnimation;
