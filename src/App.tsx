import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import Index from "./pages/Index";
import Register from "./pages/Register";
import Login from "./pages/Login";
import ForgotPassword from "./pages/ForgotPassword";
import Home from "./pages/Home";
import Transfer from "./pages/Transfer";
import Receive from "./pages/Receive";
import Transactions from "./pages/Transactions";
import TransactionLookup from "./pages/TransactionLookup";
import VirtualCards from "./pages/VirtualCards";
import Settings from "./pages/Settings";
import NotFound from "./pages/NotFound";
import CheckoutPay from "./pages/CheckoutPay";
import Bills from "./pages/Bills";
import SalesHistory from "./pages/SalesHistory";
import Business from "./pages/Business";
import Admin from "./pages/Admin";
import StockMarket from "./pages/StockMarket";
import ApiDocs from "./pages/ApiDocs";
import ApiPayment from "./pages/ApiPayment";
import Connect from "./pages/Connect";
import Exchange from "./pages/Exchange";
import Loans from "./pages/Loans";
import CRSManagement from "./pages/CRSManagement";
import AppLayout from "./components/AppLayout";
import PageTransition from "./components/PageTransition";
import SplashScreen from "./components/SplashScreen";

const queryClient = new QueryClient();

const WithLayout = ({ children }: { children: React.ReactNode }) => (
  <AppLayout><PageTransition>{children}</PageTransition></AppLayout>
);


const AnimatedRoutes = () => {
  const location = useLocation();

  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname}>
        {/* Public routes - no sidebar */}
        <Route path="/" element={<PageTransition><Index /></PageTransition>} />
        <Route path="/register" element={<PageTransition><Register /></PageTransition>} />
        <Route path="/login" element={<PageTransition><Login /></PageTransition>} />
        <Route path="/forgot-password" element={<PageTransition><ForgotPassword /></PageTransition>} />
        <Route path="/pay/:code" element={<PageTransition><CheckoutPay /></PageTransition>} />
        <Route path="/api-pay" element={<PageTransition><ApiPayment /></PageTransition>} />
        <Route path="/connect" element={<PageTransition><Connect /></PageTransition>} />

        {/* Authenticated routes - with sidebar */}
        <Route path="/home" element={<WithLayout><Home /></WithLayout>} />
        <Route path="/transfer" element={<WithLayout><Transfer /></WithLayout>} />
        <Route path="/receive" element={<WithLayout><Receive /></WithLayout>} />
        <Route path="/transactions" element={<WithLayout><Transactions /></WithLayout>} />
        <Route path="/transaction-lookup" element={<WithLayout><TransactionLookup /></WithLayout>} />
        <Route path="/virtual-cards" element={<WithLayout><VirtualCards /></WithLayout>} />
        <Route path="/settings" element={<WithLayout><Settings /></WithLayout>} />
        <Route path="/bills" element={<WithLayout><Bills /></WithLayout>} />
        <Route path="/business" element={<WithLayout><Business /></WithLayout>} />
        <Route path="/sales-history" element={<WithLayout><SalesHistory /></WithLayout>} />
        <Route path="/admin" element={<WithLayout><Admin /></WithLayout>} />
        <Route path="/stocks" element={<WithLayout><StockMarket /></WithLayout>} />
        <Route path="/exchange" element={<WithLayout><Exchange /></WithLayout>} />
        <Route path="/loans" element={<WithLayout><Loans /></WithLayout>} />
        <Route path="/crs-management" element={<WithLayout><CRSManagement /></WithLayout>} />
        <Route path="/api-docs" element={<WithLayout><ApiDocs /></WithLayout>} />

        <Route path="*" element={<PageTransition><NotFound /></PageTransition>} />
      </Routes>
    </AnimatePresence>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <SplashScreen>
          <AnimatedRoutes />
        </SplashScreen>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
