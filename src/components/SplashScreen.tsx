import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import phonixBird from '@/assets/phonix-bird-logo.png';

const SPLASH_KEY = 'phonixpay_splash_shown';

interface SplashScreenProps {
  children: React.ReactNode;
}

const SplashScreen = ({ children }: SplashScreenProps) => {
  const [phase, setPhase] = useState<'logo' | 'slide' | 'text' | 'fadeout' | 'done'>('done');

  useEffect(() => {
    const alreadyShown = sessionStorage.getItem(SPLASH_KEY);
    if (alreadyShown) {
      setPhase('done');
      return;
    }

    setPhase('logo');

    const timers = [
      setTimeout(() => setPhase('slide'), 1000),
      setTimeout(() => setPhase('text'), 1600),
      setTimeout(() => setPhase('fadeout'), 2800),
      setTimeout(() => {
        setPhase('done');
        sessionStorage.setItem(SPLASH_KEY, 'true');
      }, 3400),
    ];

    return () => timers.forEach(clearTimeout);
  }, []);

  if (phase === 'done') {
    return <>{children}</>;
  }

  return (
    <>
      {/* Hidden children so they can mount/load */}
      <div style={{ display: 'none' }}>{children}</div>

      <AnimatePresence>
        {phase !== 'fadeout' && phase !== 'logo' && phase !== 'slide' && phase !== 'text' ? null : (
          <motion.div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-white"
            initial={{ opacity: 1 }}
            animate={{ opacity: phase === 'fadeout' ? 0 : 1 }}
            transition={{ duration: 0.6, ease: [0.4, 0, 0.2, 1] }}
          >
            <div className="flex items-center gap-1">
              {/* Phoenix bird logo */}
              <motion.div
                className="flex items-center"
                initial={{ x: 0 }}
                animate={{
                  x: phase === 'slide' || phase === 'text' || phase === 'fadeout' ? -8 : 0,
                }}
                transition={{ duration: 0.5, ease: [0.4, 0, 0.2, 1] }}
              >
                <motion.img
                  src={phonixBird}
                  alt="PhonixPay"
                  className="h-16 w-16 object-contain"
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                />

                {/* "Phonix" text - appears with logo */}
                <motion.span
                  className="text-3xl font-bold text-gray-900 tracking-tight ml-2"
                  initial={{ opacity: 0, x: -10 }}
                  animate={{
                    opacity: 1,
                    x: 0,
                  }}
                  transition={{ duration: 0.5, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
                >
                  Phonix
                </motion.span>
              </motion.div>

              {/* "Pay" text - slides in */}
              <motion.span
                className="text-3xl font-bold tracking-tight"
                style={{
                  background: 'linear-gradient(135deg, #f97316, #ef4444)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                }}
                initial={{ opacity: 0, x: -20, width: 0 }}
                animate={{
                  opacity: phase === 'text' || phase === 'fadeout' ? 1 : 0,
                  x: phase === 'text' || phase === 'fadeout' ? 0 : -20,
                  width: phase === 'text' || phase === 'fadeout' ? 'auto' : 0,
                }}
                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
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
