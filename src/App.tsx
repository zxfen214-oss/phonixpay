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

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/register" element={<Register />} />
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/home" element={<Home />} />
          <Route path="/transfer" element={<Transfer />} />
          <Route path="/receive" element={<Receive />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/transaction-lookup" element={<TransactionLookup />} />
          <Route path="/virtual-cards" element={<VirtualCards />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/bills" element={<Bills />} />
          <Route path="/sales-history" element={<SalesHistory />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/pay/:code" element={<CheckoutPay />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
