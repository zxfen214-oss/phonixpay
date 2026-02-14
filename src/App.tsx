import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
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
import Admin from "./pages/Admin";
import AppLayout from "./components/AppLayout";

const queryClient = new QueryClient();

const WithLayout = ({ children }: { children: React.ReactNode }) => (
  <AppLayout>{children}</AppLayout>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
          {/* Public routes - no sidebar */}
          <Route path="/" element={<Index />} />
          <Route path="/register" element={<Register />} />
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/pay/:code" element={<CheckoutPay />} />

          {/* Authenticated routes - with sidebar */}
          <Route path="/home" element={<WithLayout><Home /></WithLayout>} />
          <Route path="/transfer" element={<WithLayout><Transfer /></WithLayout>} />
          <Route path="/receive" element={<WithLayout><Receive /></WithLayout>} />
          <Route path="/transactions" element={<WithLayout><Transactions /></WithLayout>} />
          <Route path="/transaction-lookup" element={<WithLayout><TransactionLookup /></WithLayout>} />
          <Route path="/virtual-cards" element={<WithLayout><VirtualCards /></WithLayout>} />
          <Route path="/settings" element={<WithLayout><Settings /></WithLayout>} />
          <Route path="/bills" element={<WithLayout><Bills /></WithLayout>} />
          <Route path="/sales-history" element={<WithLayout><SalesHistory /></WithLayout>} />
          <Route path="/admin" element={<WithLayout><Admin /></WithLayout>} />

          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
