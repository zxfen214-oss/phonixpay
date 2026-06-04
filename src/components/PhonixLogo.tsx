import { useEffect, useState } from 'react';
import phonixpayLogo from '@/assets/phonixpay-logo.png';
import phonixpayLogoDark from '@/assets/phonixpay-logo-dark.png';

interface PhonixLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizeClasses = {
  sm: 'w-16 h-16',
  md: 'w-20 h-20',
  lg: 'w-28 h-28',
  xl: 'w-36 h-36',
};

const PhonixLogo = ({ size = 'md', className = '' }: PhonixLogoProps) => {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    const root = document.documentElement;
    const update = () => setIsDark(root.classList.contains('dark'));
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return (
    <img
      src={isDark ? phonixpayLogoDark : phonixpayLogo}
      alt="PhonixPay"
      className={`${sizeClasses[size]} rounded-2xl object-cover ${className}`}
    />
  );
};

export default PhonixLogo;
