import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import phonixBird from '@/assets/phonix-bird-logo.png';

const SPLASH_KEY = 'phonixpay_splash_shown';

interface SplashScreenProps {
  children: React.ReactNode;
}

// Preload the image immediately on module load
const preloadedImage = new Image();
preloadedImage.src = phonixBird;

const SplashScreen = ({ children }: SplashScreenProps) => {
  const [phase, setPhase] = useState<'loading' | 'logo' | 'slide' | 'fadeout' | 'done'>(() => {
    const alreadyShown = sessionStorage.getItem(SPLASH_KEY);
    return alreadyShown ? 'done' : 'loading';
  });
  const imageReady = useRef(preloadedImage.complete);

  useEffect(() => {
    if (phase === 'done') return;

    const start = () => {
      setPhase('logo');
      const timers = [
        setTimeout(() => setPhase('slide'), 900),
        setTimeout(() => setPhase('fadeout'), 2200),
        setTimeout(() => {
          setPhase('done');
          sessionStorage.setItem(SPLASH_KEY, 'true');
        }, 2800),
      ];
      return timers;
    };

    if (imageReady.current) {
      const timers = start();
      return () => timers.forEach(clearTimeout);
    }

    const onLoad = () => {
      imageReady.current = true;
      const timers = start();
      // Can't clean these up from onLoad, but they're short-lived
      return timers;
    };
    preloadedImage.addEventListener('load', onLoad);
    return () => preloadedImage.removeEventListener('load', onLoad);
  }, [phase]);

  if (phase === 'done') {
    return <>{children}</>;
  }

  const showPay = phase === 'slide' || phase === 'fadeout';

  return (
    <>
      <div style={{ display: 'none' }}>{children}</div>

      <AnimatePresence>
        {(phase === 'loading' || phase === 'logo' || phase === 'slide' || phase === 'fadeout') && (
          <motion.div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-white"
            initial={{ opacity: 1 }}
            animate={{ opacity: phase === 'fadeout' ? 0 : 1 }}
            transition={{ duration: 0.5, ease: [0.4, 0, 0.2, 1] }}
          >
            <div className="flex items-center">
              {/* Phoenix bird logo */}
              <motion.img
                src={phonixBird}
                alt="PhonixPay"
                className="h-20 w-20 object-contain"
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{
                  opacity: phase !== 'loading' ? 1 : 0,
                  scale: phase !== 'loading' ? 1 : 0.6,
                  x: showPay ? -4 : 0,
                }}
                transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
              />

              {/* "Pay" text - slides in smoothly */}
              <motion.span
                className="text-4xl font-extrabold tracking-tight overflow-hidden"
                style={{
                  background: 'linear-gradient(135deg, #f97316, #ef4444)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                }}
                initial={{ opacity: 0, x: -15, maxWidth: 0 }}
                animate={{
                  opacity: showPay ? 1 : 0,
                  x: showPay ? 0 : -15,
                  maxWidth: showPay ? 100 : 0,
                }}
                transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              >
                Pay
              </motion.span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default SplashScreen;
