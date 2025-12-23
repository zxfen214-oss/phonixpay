import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';

const Index = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-8 text-center">
        <div className="space-y-4">
          <div className="w-20 h-20 mx-auto bg-primary rounded-2xl flex items-center justify-center">
            <span className="text-3xl font-bold text-primary-foreground">P</span>
          </div>
          <h1 className="text-3xl font-bold text-foreground">PhonixPay</h1>
          <p className="text-muted-foreground">Secure transfers with Face ID</p>
        </div>

        <div className="space-y-3">
          <Button className="w-full" onClick={() => navigate('/register')}>
            Create Account
          </Button>
          <Button variant="outline" className="w-full" onClick={() => navigate('/login')}>
            Log In
          </Button>
        </div>
      </div>
    </div>
  );
};

export default Index;
