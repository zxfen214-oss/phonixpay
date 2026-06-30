import { motion } from 'framer-motion';

interface PageTransitionProps {
  children: React.ReactNode;
}

const EASE = [0.22, 1, 0.36, 1] as const;

const PageTransition = ({ children }: PageTransitionProps) => (
  <motion.div
    initial={{ opacity: 0, y: 18, scale: 0.97, filter: 'blur(10px)' }}
    animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
    exit={{ opacity: 0, y: -10, scale: 0.96, filter: 'blur(12px)' }}
    transition={{ duration: 0.5, ease: EASE }}
  >
    {children}
  </motion.div>
);

export default PageTransition;
