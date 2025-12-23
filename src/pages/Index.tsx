import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import ThemeToggle from '@/components/ThemeToggle';
import phonixpayLogo from '@/assets/phonixpay-logo.png';

const Index = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4 relative">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      
      <div className="w-full max-w-sm space-y-10 text-center">
        <div className="space-y-6">
          <div className="relative">
            <img 
              src={phonixpayLogo} 
              alt="PhonixPay" 
              className="w-28 h-28 mx-auto rounded-3xl object-cover shadow-2xl" 
            />
            <div className="absolute inset-0 w-28 h-28 mx-auto rounded-3xl animate-pulse-glow" />
          </div>
          <div className="space-y-2">
            <h1 className="text-4xl font-bold text-foreground tracking-tight">PhonixPay</h1>
            <p className="text-muted-foreground">Secure transfers with Face ID</p>
          </div>
        </div>

        <div className="space-y-4">
          <Button 
            className="w-full h-12 text-base font-semibold rounded-xl gradient-primary hover:opacity-90 transition-opacity" 
            onClick={() => navigate('/register')}
          >
            Create Account
          </Button>
          <Button 
            variant="outline" 
            className="w-full h-12 text-base font-semibold rounded-xl glass-card hover:border-primary/50" 
            onClick={() => navigate('/login')}
          >
            Log In
          </Button>
        </div>
      </div>
    </div>
  );
};

export default Index;
