import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';

const Index = () => {
  const navigate = useNavigate();

  useEffect(() => {
    const isLoggedIn = localStorage.getItem('phoenixpay_logged_in');
    if (isLoggedIn === 'true') {
      navigate('/home');
    }
  }, [navigate]);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-10 text-center">
        <div className="space-y-6 animate-fade-in">
          <div className="relative inline-block bounce-in">
            <PhonixLogo size="xl" className="mx-auto" />
            <div className="absolute inset-0 rounded-3xl animate-pulse-glow pointer-events-none" />
          </div>
          <div className="space-y-2 animate-fade-in-up" style={{ animationDelay: '0.2s' }}>
            <h1 className="text-4xl font-bold text-foreground tracking-tight">PhonixPay</h1>
            <p className="text-muted-foreground">Secure transfers with Face ID</p>
          </div>
        </div>

        <div className="space-y-4">
          <HapticButton 
            className="w-full h-12 text-base font-semibold rounded-xl gradient-primary hover:opacity-90 animate-fade-in-up" 
            style={{ animationDelay: '0.3s' }}
            onClick={() => navigate('/register')}
          >
            Create Account
          </HapticButton>
          <HapticButton 
            variant="outline" 
            className="w-full h-12 text-base font-semibold rounded-xl glass-card hover:border-primary/50 animate-fade-in-up" 
            style={{ animationDelay: '0.4s' }}
            onClick={() => navigate('/login')}
          >
            Log In
          </HapticButton>
        </div>
      </div>
    </div>
  );
};

export default Index;
