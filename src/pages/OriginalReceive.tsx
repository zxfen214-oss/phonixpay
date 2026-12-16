import { useEffect, useState, useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowLeft, Download, Share2, Copy, Check, Hash, Landmark, Plus, Trash2, Power } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatNumberWithCommas, getNumericValue } from '@/lib/formatNumber';

import { toast } from 'sonner';
import html2canvas from 'html2canvas';
import { supabase } from '@/integrations/supabase/client';
import { formatCRS } from '@/lib/freshData';
import type { RestoredBank } from '@/lib/restoredCardTypes';

const Receive = ({user}:{user:{username:string}}) => {
  const navigate = useNavigate();
  const qrRef = useRef<HTMLDivElement>(null);
  const [amount, setAmount] = useState('');
  const [copied, setCopied] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [accounts, setAccounts] = useState<RestoredBank[]>([]);
  const [creating, setCreating] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const createAccount=()=>navigate('/virtual-cards?tab=banks');
  useEffect(()=>{let active=true;(supabase as any).rpc('phonix_my_cards').then(({data,error}:any)=>{if(active&&!error)setAccounts((data?.banks||[]).filter((bank:RestoredBank)=>bank.account_type==='checking'));});return()=>{active=false;};},[]);
  const copyField = async (label: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedField(label);
    setTimeout(() => setCopiedField(null), 1500);
  };

  const hasAmount = /[1-9]/.test(amount);


  // Generate transfer code - format: USERNAME or USERNAME-AMOUNT
  const transferCode = hasAmount
    ? `${user.username.toUpperCase()}:${amount.replace(/,/g,'')}`
    : user.username.toUpperCase();

  // Create payment data for QR code - structured for easy parsing
  const paymentData = {
    app: 'PhonixPay',
    recipient: user.username,
    amount: hasAmount ? amount.replace(/,/g,'') : undefined,
    timestamp: Date.now(),
  };

  const qrValue = JSON.stringify(paymentData);

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value.replace(/,/g, '');
    if (/^\d{0,22}(\.\d{0,2})?$/.test(rawValue)) {
      const formatted = formatNumberWithCommas(rawValue);
      setAmount(formatted);
    }
  };

  const copyUsername = async () => {
    try {
      await navigator.clipboard.writeText(user.username);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  const copyTransferCode = async () => {
    try {
      await navigator.clipboard.writeText(transferCode);
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  const downloadQR = async () => {
    if (!qrRef.current) return;
    setIsDownloading(true);
    try {
      const canvas = await html2canvas(qrRef.current, {
        backgroundColor: '#ffffff',
        scale: 2,
      });
      const link = document.createElement('a');
      link.download = `PhonixPay-${user.username}-QR.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (err) {
      console.error('Failed to download QR:', err);
    }
    setIsDownloading(false);
  };

  const shareQR = async () => {
    if (!qrRef.current) return;
    try {
      const canvas = await html2canvas(qrRef.current, {
        backgroundColor: '#ffffff',
        scale: 2,
      });
      canvas.toBlob(async (blob) => {
        if (!blob) return;
        const file = new File([blob], `PhonixPay-${user.username}-QR.png`, { type: 'image/png' });
        if (navigator.share && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: 'PhonixPay Payment QR',
            text: `Pay ${user.username} on PhonixPay${hasAmount ? ` - ${amount} CRS` : ''}`,
          });
        } else {
          downloadQR();
        }
      });
    } catch (err) {
      console.error('Failed to share QR:', err);
    }
  };

  return (
    <div className="p-4 md:p-8">
      <div className="max-w-lg mx-auto space-y-6">
        <h1 className="text-2xl font-bold text-foreground">Receive Payment</h1>

        {/* QR Code Card */}
        <div ref={qrRef} className="bg-card rounded-2xl p-6 space-y-6">
          <div className="text-center space-y-2">
            <PhonixLogo size="lg" className="mx-auto" />
            <p className="text-sm text-muted-foreground">Scan to pay</p>
          </div>

          {/* QR Code */}
          <div className="flex justify-center animate-scale-in" style={{ animationDelay: '0.2s' }}>
            <div className="bg-white p-4 rounded-2xl shadow-lg">
              <QRCodeSVG
                value={qrValue}
                size={220}
                level="H"
                includeMargin={false}
                fgColor="#0aaaf7"
                bgColor="#ffffff"
              />
            </div>
          </div>

          {/* Username */}
          <div className="text-center space-y-2">
            <p className="text-2xl font-bold text-foreground">@{user.username}</p>
            {hasAmount && (
              <p className="text-lg text-primary font-semibold">
                {amount} CRS
              </p>
            )}
          </div>
        </div>

        {/* Amount Input */}
        <div className="space-y-2">
          <Label htmlFor="amount" className="text-sm font-medium">Request Amount (Optional)</Label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-medium" >₡</span>
            <Input
              id="amount"
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              className="pl-8 h-12 rounded-xl text-lg font-semibold"
              value={amount}
              onChange={handleAmountChange}
            />
          </div>
        </div>

        {/* Transfer Code */}
        <div className="space-y-2">
          <Label className="text-sm font-medium">Transfer Code</Label>
          <div className="flex gap-2">
            <div className="flex-1 h-12 rounded-xl bg-muted/50 border border-border flex items-center justify-center px-4">
              <span className="font-mono text-lg font-semibold tracking-wider text-foreground">
                {transferCode}
              </span>
            </div>
            <HapticButton
              variant="outline"
              size="icon"
              className="h-12 w-12 rounded-xl"
              onClick={copyTransferCode}
            >
              {codeCopied ? (
                <Check className="w-5 h-5 text-success" />
              ) : (
                <Hash className="w-5 h-5" />
              )}
            </HapticButton>
          </div>
          <p className="text-xs text-muted-foreground">
            Share this code for others to send you money
          </p>
        </div>

        {/* Copy Username */}
        <HapticButton
          variant="outline"
          className="w-full h-12 rounded-xl glass-card gap-2"
          onClick={copyUsername}
        >
          {copied ? (
            <>
              <Check className="w-5 h-5 text-success" />
              Copied!
            </>
          ) : (
            <>
              <Copy className="w-5 h-5" />
              Copy Username
            </>
          )}
        </HapticButton>

        {/* Share/Download buttons */}
        <div className="flex gap-3">
          <HapticButton
            variant="outline"
            className="flex-1 h-12 rounded-xl glass-card gap-2"
            onClick={downloadQR}
            disabled={isDownloading}
          >
            <Download className="w-5 h-5" />
            Save QR
          </HapticButton>
          <HapticButton
            variant="outline"
            className="flex-1 h-12 rounded-xl glass-card gap-2"
            onClick={shareQR}
          >
            <Share2 className="w-5 h-5" />
            Share
          </HapticButton>
        </div>

        {/* Checking Accounts — for receiving from external websites */}
        <div className="space-y-3 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Landmark className="w-5 h-5 text-primary" />
              <h2 className="text-lg font-bold">Checking Accounts</h2>
            </div>
            <HapticButton
              size="sm"
              className="rounded-xl gradient-primary text-white gap-1"
              onClick={createAccount}
            >
              <Plus className="w-4 h-4" /> New
            </HapticButton>
          </div>
          <p className="text-xs text-muted-foreground">
            Receive CRS using your username or QR code. Manage your bank balances in Cards & Banks.
          </p>

          {accounts.length === 0 && (
            <div className="rounded-2xl border border-dashed border-border/60 p-6 text-center text-sm text-muted-foreground">
              No checking accounts yet. Create one in Cards & Banks.
            </div>
          )}

          {accounts.map((acc) => (
            <div key={acc.id} className="glass-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold">{acc.bank_name}</p>
                  <p className={`text-xs ${acc.active ? 'text-success' : 'text-muted-foreground'}`}>
                    {acc.active ? '● Active' : '○ Disabled'}
                  </p>
                </div>
                <HapticButton variant="outline" size="sm" onClick={createAccount}>Manage</HapticButton>
              </div>

              {[
                { label: 'Account ID', value: acc.id },
                { label: 'Balance', value: formatCRS(acc.balance_crs)+' CRS' },
                { label: 'Receive as', value: '@'+user.username },
              ].map((f) => (
                <div key={f.label} className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{f.label}</p>
                    <p className="font-mono text-sm truncate">{f.value}</p>
                  </div>
                  <HapticButton
                    size="icon"
                    variant="outline"
                    className="h-8 w-8 rounded-lg shrink-0"
                    onClick={() => copyField(`${acc.id}-${f.label}`, f.value)}
                  >
                    {copiedField === `${acc.id}-${f.label}` ? (
                      <Check className="w-4 h-4 text-success" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </HapticButton>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default Receive;
