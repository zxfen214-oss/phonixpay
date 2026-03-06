import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import phonixBird from '@/assets/phonix-bird-logo.png';

const SPLASH_KEY = 'phonixpay_splash_shown';

interface SplashScreenProps {
  children: React.ReactNode;
}

const SplashScreen = ({ children }: SplashScreenProps) => {
  const [phase, setPhase] = useState<'logo' | 'slide' | 'fadeout' | 'done'>(() => {
    const alreadyShown = sessionStorage.getItem(SPLASH_KEY);
    return alreadyShown ? 'done' : 'logo';
  });

  useEffect(() => {
    if (phase === 'done') return;

    // Start animation immediately - no waiting for image load
    const timers = [
      setTimeout(() => setPhase('slide'), 800),
      setTimeout(() => setPhase('fadeout'), 1800),
      setTimeout(() => {
        setPhase('done');
        sessionStorage.setItem(SPLASH_KEY, 'true');
      }, 2300),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  if (phase === 'done') {
    return <>{children}</>;
  }

  const showPay = phase === 'slide' || phase === 'fadeout';

  return (
    <>
      <div style={{ display: 'none' }}>{children}</div>

      <AnimatePresence>
        {(phase === 'logo' || phase === 'slide' || phase === 'fadeout') && (
          <motion.div
            className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-white"
            initial={{ opacity: 1 }}
            animate={{ opacity: phase === 'fadeout' ? 0 : 1 }}
            transition={{ duration: 0.4, ease: [0.4, 0, 0.2, 1] }}
          >
            <div className="flex items-center">
              <motion.img
                src={phonixBird}
                alt="PhonixPay"
                className="h-20 w-20 object-contain"
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  x: showPay ? -4 : 0,
                }}
                transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              />

              <AnimatePresence>
                {showPay && (
                  <motion.span
                    className="text-4xl font-extrabold tracking-tight whitespace-nowrap"
                    style={{
                      background: 'linear-gradient(135deg, #f97316, #ef4444)',
                      WebkitBackgroundClip: 'text',
                      WebkitTextFillColor: 'transparent',
                    }}
                    initial={{ opacity: 0, x: 20, width: 0 }}
                    animate={{ opacity: 1, x: 0, width: 'auto' }}
                    transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                  >
                    Pay
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default SplashScreen;
