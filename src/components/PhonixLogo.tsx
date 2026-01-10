import phonixpayLogo from '@/assets/phonixpay-logo.png';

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
  return (
    <img 
      src={phonixpayLogo} 
      alt="PhonixPay" 
      className={`${sizeClasses[size]} rounded-2xl object-cover ${className}`}
    />
  );
};

export default PhonixLogo;
