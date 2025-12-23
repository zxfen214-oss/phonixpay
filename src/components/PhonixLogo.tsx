import phonixpayLogo from '@/assets/phonixpay-logo.png';
import phonixpayLogoDark from '@/assets/phonixpay-logo-dark.png';
import { useEffect, useState } from 'react';

interface PhonixLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizeClasses = {
  sm: 'w-12 h-12',
  md: 'w-16 h-16',
  lg: 'w-20 h-20',
  xl: 'w-28 h-28',
};

const PhonixLogo = ({ size = 'md', className = '' }: PhonixLogoProps) => {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const checkDark = () => {
      setIsDark(document.documentElement.classList.contains('dark'));
    };
    checkDark();
    
    const observer = new MutationObserver(checkDark);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    
    return () => observer.disconnect();
  }, []);

  const logo = isDark ? phonixpayLogoDark : phonixpayLogo;

  return (
    <img 
      src={logo} 
      alt="PhonixPay" 
      className={`${sizeClasses[size]} rounded-2xl object-cover shadow-xl ${className}`}
    />
  );
};

export default PhonixLogo;
