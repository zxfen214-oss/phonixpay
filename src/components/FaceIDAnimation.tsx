import { useEffect, useState } from 'react';

interface FaceIDAnimationProps {
  onComplete: () => void;
}

const FaceIDAnimation = ({ onComplete }: FaceIDAnimationProps) => {
  const [phase, setPhase] = useState<'active' | 'completed'>('active');

  useEffect(() => {
    const timer = setTimeout(() => {
      setPhase('completed');
    }, 800);

    const completeTimer = setTimeout(() => {
      onComplete();
    }, 1600);

    return () => {
      clearTimeout(timer);
      clearTimeout(completeTimer);
    };
  }, [onComplete]);

  return (
    <div className="fixed inset-0 bg-muted/90 backdrop-blur-sm z-50 flex items-center justify-center">
      <div className={`w-20 h-20 relative ${phase === 'active' ? 'active' : ''} ${phase === 'completed' ? 'completed' : ''}`}>
        {/* Face ID Icon */}
        <svg 
          className={`absolute inset-0 w-full h-full transition-all duration-500 ${phase === 'active' ? 'opacity-0 scale-125' : 'opacity-100 scale-100'}`}
          viewBox="0 0 30 30"
          fill="none"
          stroke="hsl(var(--muted-foreground))"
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

        {/* Circles */}
        <div 
          className={`absolute inset-0 rounded-full border-[3px] border-green-400 transition-all duration-1000 ${
            phase === 'active' ? 'opacity-100' : 'opacity-100'
          }`}
          style={{ 
            transform: phase === 'active' ? 'rotateX(360deg)' : 'rotateX(0deg)',
            transition: 'transform 1s ease-out, opacity 0.3s'
          }}
        />
        <div 
          className={`absolute inset-0 rounded-full border-[3px] border-blue-400 transition-all duration-1000 ${
            phase === 'active' ? 'opacity-100' : 'opacity-100'
          }`}
          style={{ 
            transform: phase === 'active' ? 'rotateY(360deg)' : 'rotateY(0deg)',
            transition: 'transform 1s ease-out, opacity 0.3s'
          }}
        />
        <div 
          className={`absolute inset-0 rounded-full border-[3px] transition-all duration-1000 ${
            phase === 'completed' ? 'border-foreground' : 'border-purple-400'
          }`}
          style={{ 
            transform: phase === 'active' ? 'rotateY(360deg) rotateX(360deg)' : 'rotateY(0deg) rotateX(0deg)',
            transition: 'transform 1s ease-out, opacity 0.3s, border-color 0.3s'
          }}
        />

        {/* Tick mark */}
        <svg 
          className={`absolute inset-0 w-full h-full transition-opacity duration-300 ${phase === 'completed' ? 'opacity-100' : 'opacity-0'}`}
          viewBox="0 0 80 80"
        >
          <path 
            className={phase === 'completed' ? 'animate-[dash_0.3s_linear_forwards]' : ''}
            stroke="hsl(var(--foreground))"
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
    </div>
  );
};

export default FaceIDAnimation;
