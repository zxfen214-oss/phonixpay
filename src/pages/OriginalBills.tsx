import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Zap, Flame, Droplets, Wifi, Phone, Tv, Car, Home, Building2, Check, Download, Share2, CreditCard } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import PhonixLogo from '@/components/PhonixLogo';


const BILL_CATEGORIES = [
  { id: 'electricity', name: 'Electricity', icon: Zap, color: 'text-yellow-500', bg: 'bg-yellow-500/10' },
  { id: 'gas', name: 'Gas', icon: Flame, color: 'text-orange-500', bg: 'bg-orange-500/10' },
  { id: 'water', name: 'Water', icon: Droplets, color: 'text-blue-500', bg: 'bg-blue-500/10' },
  { id: 'internet', name: 'Internet', icon: Wifi, color: 'text-purple-500', bg: 'bg-purple-500/10' },
  { id: 'phone', name: 'Phone', icon: Phone, color: 'text-green-500', bg: 'bg-green-500/10' },
  { id: 'cable', name: 'Cable TV', icon: Tv, color: 'text-pink-500', bg: 'bg-pink-500/10' },
  { id: 'vehicle', name: 'Vehicle Tax', icon: Car, color: 'text-red-500', bg: 'bg-red-500/10' },
  { id: 'property', name: 'Property Tax', icon: Home, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
  { id: 'municipal', name: 'Municipal', icon: Building2, color: 'text-cyan-500', bg: 'bg-cyan-500/10' },
];

const Bills=()=>{const [phase,setPhase]=useState<'menu'|'category'>('menu');
  // Menu Phase - Initial screen
  if (phase === 'menu') {
    return (
      <div className="p-4 md:p-8">
        <div className="max-w-lg mx-auto space-y-6">
          <h1 className="text-2xl font-bold text-foreground">Pay Bills</h1>

          {/* Main Action */}
          <div>
            <HapticButton
              className="w-full h-32 gradient-primary rounded-2xl flex flex-col items-center justify-center gap-3 shadow-xl"
              onClick={() => {
                triggerHaptic('light');
                setPhase('category');
              }}
            >
              <Building2 className="w-10 h-10" />
              <span className="text-lg font-semibold">Send Payment to Government</span>
            </HapticButton>
          </div>

          {/* Info Card */}
          <div className="glass-card rounded-2xl p-6 space-y-3">
            <h3 className="font-semibold text-foreground">Supported Bill Types (temporarily unavailable)</h3>
            <div className="grid grid-cols-3 gap-3">
              {BILL_CATEGORIES.slice(0, 6).map((cat) => {
                const Icon = cat.icon;
                return (
                  <div key={cat.id} className="flex flex-col items-center gap-1 text-center">
                    <div className={`w-10 h-10 rounded-full ${cat.bg} flex items-center justify-center`}>
                      <Icon className={`w-5 h-5 ${cat.color}`} />
                    </div>
                    <span className="text-xs text-muted-foreground">{cat.name}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Category Selection Phase
  if (phase === 'category') {
    return (
      <div className="min-h-screen bg-background p-4 md:p-6">
        <div className="max-w-md mx-auto space-y-6">
          {/* Header */}
          <div className="flex items-center gap-4">
            <HapticButton variant="ghost" size="icon" onClick={() => setPhase('menu')} className="rounded-full">
              <ArrowLeft className="w-5 h-5" />
            </HapticButton>
            <h1 className="text-xl font-bold text-foreground">Select Category</h1>
          </div>

          <p className="text-sm text-muted-foreground">Government bill settlement is not yet enabled.</p>
          {/* Categories Grid */}
          <div className="grid grid-cols-3 gap-4">
            {BILL_CATEGORIES.map((category, index) => {
              const Icon = category.icon;
              return (
                <HapticButton
                  key={category.id}
                  variant="outline"
                  className="h-28 flex-col gap-2 rounded-2xl glass-card hover:border-primary/50 transition-all"
                  disabled
                >
                  <div className={`w-12 h-12 rounded-full ${category.bg} flex items-center justify-center`}>
                    <Icon className={`w-6 h-6 ${category.color}`} />
                  </div>
                  <span className="font-medium text-xs text-foreground">{category.name}</span>
                </HapticButton>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

return null;};
export default Bills;
