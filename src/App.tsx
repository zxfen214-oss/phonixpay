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

const APP_ROUTES = [
  '/home', '/transfer', '/receive', '/transactions', '/transaction-lookup', '/virtual-cards',
  '/settings', '/bills', '/business', '/sales-history', '/admin', '/stocks', '/exchange',
  '/loans', '/crs-management', '/api-docs',
];

const AnimatedRoutes = () => {
  const location = useLocation();
  // All authenticated routes share one key so the AppLayout shell stays mounted
  // and only its inner content animates between pages.
  const routeKey = APP_ROUTES.includes(location.pathname) ? 'app-shell' : location.pathname;

  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={routeKey}>
        {/* Public routes - no sidebar */}
        <Route path="/" element={<PageTransition><Index /></PageTransition>} />
        <Route path="/register" element={<PageTransition><Register /></PageTransition>} />
        <Route path="/login" element={<PageTransition><Login /></PageTransition>} />
        <Route path="/forgot-password" element={<PageTransition><ForgotPassword /></PageTransition>} />
        <Route path="/pay/:code" element={<PageTransition><CheckoutPay /></PageTransition>} />
        <Route path="/api-pay" element={<PageTransition><ApiPayment /></PageTransition>} />
        <Route path="/connect" element={<PageTransition><Connect /></PageTransition>} />

        {/* Authenticated routes - with sidebar */}
        <Route element={<PageTransition><AppLayout /></PageTransition>}>
          <Route path="/home" element={<Home />} />
          <Route path="/transfer" element={<Transfer />} />
          <Route path="/receive" element={<Receive />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/transaction-lookup" element={<TransactionLookup />} />
          <Route path="/virtual-cards" element={<VirtualCards />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/bills" element={<Bills />} />
          <Route path="/business" element={<Business />} />
          <Route path="/sales-history" element={<SalesHistory />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/stocks" element={<StockMarket />} />
          <Route path="/exchange" element={<Exchange />} />
          <Route path="/loans" element={<Loans />} />
          <Route path="/crs-management" element={<CRSManagement />} />
          <Route path="/api-docs" element={<ApiDocs />} />
        </Route>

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
