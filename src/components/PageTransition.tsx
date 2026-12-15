import { motion } from 'framer-motion';

interface PageTransitionProps {
  children: React.ReactNode;
}

const EASE = [0.16, 1, 0.3, 1] as const;

// Transform/opacity only: animating `filter: blur()` on full pages was janky on mobile GPUs.
const PageTransition = ({ children }: PageTransitionProps) => (
  <motion.div
    initial={{ opacity: 0, y: 10 }}
    animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: -6 }}
    transition={{ duration: 0.32, ease: EASE }}
  >
    {children}
  </motion.div>
);

export default PageTransition;
