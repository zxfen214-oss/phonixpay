import { useState, useEffect } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import phonixBird from '@/assets/phonix-bird-logo.png';
import { getSessionPreference, setSessionPreference } from '@/lib/preferences';

const SPLASH_KEY = 'phonixpay_splash_shown';
const EASE = [0.22, 1, 0.36, 1] as const;

interface SplashScreenProps {
  children: React.ReactNode;
}

const SplashScreen = ({ children }: SplashScreenProps) => {
  const reducedMotion = useReducedMotion();
  const [phase, setPhase] = useState<'logo' | 'slide' | 'fadeout' | 'done'>(() => {
    const alreadyShown = getSessionPreference(SPLASH_KEY);
    return alreadyShown || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'done' : 'logo';
  });

  useEffect(() => {
    if (phase === 'done') { setSessionPreference(SPLASH_KEY, 'true'); return; }
    if (reducedMotion) { setPhase('done'); setSessionPreference(SPLASH_KEY, 'true'); return; }
    const timers = [
      setTimeout(() => setPhase('slide'), 950),
      setTimeout(() => setPhase('fadeout'), 2200),
      setTimeout(() => {
        setPhase('done');
        setSessionPreference(SPLASH_KEY, 'true');
      }, 2900),
    ];
    return () => timers.forEach(clearTimeout);
  }, [reducedMotion]);

  const showPay = phase === 'slide' || phase === 'fadeout';

  return (
    <>
      {/* Keep the same parent for the app throughout the splash. Replacing it
          remounts authentication and duplicates every initial account read. */}
      <div data-app-shell hidden={phase !== 'done'}>{children}</div>

      <AnimatePresence>
        {(phase === 'logo' || phase === 'slide' || phase === 'fadeout') && (
          <motion.div
            key="splash"
            className="fixed inset-0 z-[9999] flex flex-col items-center justify-center overflow-hidden"
            initial={{ opacity: 1 }}
            animate={{ opacity: phase === 'fadeout' ? 0 : 1, filter: phase === 'fadeout' ? 'blur(14px)' : 'blur(0px)' }}
            transition={{ duration: 0.7, ease: EASE }}
            style={{ background: 'hsl(var(--background))' }}
          >
            {/* Animated accent mesh background */}
            <motion.div
              aria-hidden
              className="absolute inset-0 pointer-events-none"
              initial={{ opacity: 0, scale: 1.15 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 1.2, ease: EASE }}
              style={{
                background: `
                  radial-gradient(circle at 25% 30%, hsla(var(--primary) / 0.45), transparent 55%),
                  radial-gradient(circle at 75% 70%, hsla(var(--primary-glow) / 0.40), transparent 55%),
                  radial-gradient(circle at 50% 50%, hsla(var(--primary) / 0.25), transparent 60%)
                `,
                filter: 'blur(70px) saturate(1.4)',
              }}
            />

            {/* Soft glow halo behind logo */}
            <motion.div
              aria-hidden
              className="absolute rounded-full"
              initial={{ opacity: 0, scale: 0.4 }}
              animate={{ opacity: 0.7, scale: 1 }}
              transition={{ duration: 1.4, ease: EASE }}
              style={{
                width: 360,
                height: 360,
                background: 'radial-gradient(circle, hsla(var(--primary) / 0.35), transparent 70%)',
                filter: 'blur(40px)',
              }}
            />

            <div className="relative flex items-center">
              <motion.img
                src={phonixBird}
                alt="PhonixPay"
                className="h-24 w-24 object-contain drop-shadow-2xl"
                initial={{ opacity: 0, scale: 0.55, filter: 'blur(16px)', y: 18 }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  filter: 'blur(0px)',
                  y: 0,
                  x: showPay ? -6 : 0,
                }}
                transition={{ duration: 0.95, ease: EASE }}
              />

              <AnimatePresence>
                {showPay && (
                  <motion.span
                    className="text-6xl font-black tracking-tight whitespace-nowrap ml-2 text-foreground"
                    style={{
                      textShadow: '0 2px 24px hsla(var(--primary) / 0.55), 0 0 48px hsla(var(--primary-glow) / 0.35)',
                    }}
                    initial={{ opacity: 0, x: 28, filter: 'blur(14px)', width: 0 }}
                    animate={{ opacity: 1, x: 0, filter: 'blur(0px)', width: 'auto' }}
                    exit={{ opacity: 0, filter: 'blur(10px)' }}
                    transition={{ duration: 0.8, ease: EASE }}
                  >
                    Pay
                  </motion.span>
                )}
              </AnimatePresence>

            </div>

            {/* Subtle tagline */}
            <AnimatePresence>
              {showPay && (
                <motion.p
                  className="absolute bottom-24 text-sm text-muted-foreground tracking-widest uppercase"
                  initial={{ opacity: 0, y: 10, filter: 'blur(8px)' }}
                  animate={{ opacity: 0.8, y: 0, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, filter: 'blur(8px)' }}
                  transition={{ duration: 0.7, ease: EASE, delay: 0.15 }}
                >
                  Secure · Seamless · Instant
                </motion.p>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default SplashScreen;
