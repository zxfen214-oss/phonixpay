import { useState, useRef } from 'react';
import html2canvas from 'html2canvas';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { HapticButton } from '@/components/HapticButton';
import { Plus, Trash2, Download, Save, FileText } from 'lucide-react';
import PhonixLogo from '@/components/PhonixLogo';
import { toast } from 'sonner';

export interface ContractTransaction {
  amount: number;
  from: string;
  to: string;
  transactionId: string;
  date: string;
}

interface ContractSection {
  id: string;
  heading: string;
  points: { id: string; text: string }[];
}

interface ContractDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transaction: ContractTransaction;
}

const uid = () => Math.random().toString(36).slice(2, 10);

const defaultSections = (): ContractSection[] => [
  {
    id: uid(),
    heading: 'Scope of Agreement',
    points: [
      { id: uid(), text: 'This contract confirms the payment listed above between both parties.' },
      { id: uid(), text: 'Both parties agree to the terms outlined in the sections below.' },
    ],
  },
  {
    id: uid(),
    heading: 'Terms & Conditions',
    points: [
      { id: uid(), text: 'Payment is final and non-refundable unless otherwise agreed.' },
      { id: uid(), text: 'Each party will retain a copy of this signed contract.' },
    ],
  },
];

const ContractDialog = ({ open, onOpenChange, transaction }: ContractDialogProps) => {
  const contractRef = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState('Payment Contract');
  const [sections, setSections] = useState<ContractSection[]>(defaultSections);
  const [busy, setBusy] = useState(false);

  const updateHeading = (id: string, heading: string) =>
    setSections(s => s.map(sec => (sec.id === id ? { ...sec, heading } : sec)));

  const updatePoint = (sid: string, pid: string, text: string) =>
    setSections(s =>
      s.map(sec =>
        sec.id === sid
          ? { ...sec, points: sec.points.map(p => (p.id === pid ? { ...p, text } : p)) }
          : sec,
      ),
    );

  const addPoint = (sid: string) =>
    setSections(s =>
      s.map(sec =>
        sec.id === sid ? { ...sec, points: [...sec.points, { id: uid(), text: '' }] } : sec,
      ),
    );

  const removePoint = (sid: string, pid: string) =>
    setSections(s =>
      s.map(sec =>
        sec.id === sid ? { ...sec, points: sec.points.filter(p => p.id !== pid) } : sec,
      ),
    );

  const addSection = () =>
    setSections(s => [...s, { id: uid(), heading: 'New Section', points: [{ id: uid(), text: '' }] }]);

  const removeSection = (sid: string) => setSections(s => s.filter(sec => sec.id !== sid));

  const saveLocal = () => {
    try {
      const stored = JSON.parse(localStorage.getItem('phonix_contracts') || '[]');
      stored.unshift({
        id: uid(),
        title,
        sections,
        transaction,
        savedAt: new Date().toISOString(),
      });
      localStorage.setItem('phonix_contracts', JSON.stringify(stored.slice(0, 50)));
      toast.success('Contract saved');
    } catch (e) {
      toast.error('Failed to save contract');
    }
  };

  const downloadImage = async () => {
    if (!contractRef.current) return;
    setBusy(true);
    try {
      const canvas = await html2canvas(contractRef.current, { backgroundColor: '#ffffff', scale: 2 });
      const link = document.createElement('a');
      link.download = `${title.replace(/\s+/g, '-')}-${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      toast.success('Contract downloaded');
    } catch (e) {
      toast.error('Failed to download');
    }
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="!fixed !top-1/2 !left-1/2 !-translate-x-1/2 !-translate-y-1/2 w-[calc(100vw-2rem)] sm:w-full sm:max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="w-5 h-5" /> Convert to Contract
          </DialogTitle>
        </DialogHeader>

        <div ref={contractRef} className="bg-background p-6 rounded-xl border border-border space-y-5">
          <Input
            value={title}
            onChange={e => setTitle(e.target.value)}
            className="text-2xl font-bold text-center border-0 border-b border-border rounded-none focus-visible:ring-0 px-0"
          />

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <div className="text-muted-foreground text-xs uppercase tracking-wide">From</div>
              <div className="font-semibold">{transaction.from}</div>
            </div>
            <div>
              <div className="text-muted-foreground text-xs uppercase tracking-wide">To</div>
              <div className="font-semibold">{transaction.to}</div>
            </div>
            <div>
              <div className="text-muted-foreground text-xs uppercase tracking-wide">Amount</div>
              <div className="font-semibold">${transaction.amount.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-muted-foreground text-xs uppercase tracking-wide">Date</div>
              <div className="font-semibold">{transaction.date}</div>
            </div>
            <div className="col-span-2">
              <div className="text-muted-foreground text-xs uppercase tracking-wide">Transaction ID</div>
              <div className="font-mono text-xs">{transaction.transactionId}</div>
            </div>
          </div>

          <div className="space-y-5">
            {sections.map(sec => (
              <div key={sec.id} className="space-y-2">
                <div className="flex items-center gap-2">
                  <Input
                    value={sec.heading}
                    onChange={e => updateHeading(sec.id, e.target.value)}
                    className="text-lg font-semibold border-0 border-b border-border rounded-none focus-visible:ring-0 px-0"
                  />
                  <HapticButton
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => removeSection(sec.id)}
                    title="Remove section"
                  >
                    <Trash2 className="w-4 h-4 text-muted-foreground" />
                  </HapticButton>
                </div>
                <ul className="space-y-2 pl-4">
                  {sec.points.map(p => (
                    <li key={p.id} className="flex items-start gap-2">
                      <span className="mt-2 w-1.5 h-1.5 rounded-full bg-foreground shrink-0" />
                      <Textarea
                        value={p.text}
                        onChange={e => updatePoint(sec.id, p.id, e.target.value)}
                        rows={1}
                        className="flex-1 min-h-0 resize-none border-0 focus-visible:ring-0 px-0 py-1"
                      />
                      <HapticButton
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removePoint(sec.id, p.id)}
                        title="Remove point"
                      >
                        <Trash2 className="w-4 h-4 text-muted-foreground" />
                      </HapticButton>
                    </li>
                  ))}
                </ul>
                <HapticButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => addPoint(sec.id)}
                  className="gap-1 text-xs"
                >
                  <Plus className="w-3 h-3" /> Add point
                </HapticButton>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-center gap-2 pt-4 border-t border-border">
            <PhonixLogo size="sm" />
            <span className="text-xs text-muted-foreground">Generated by PhonixPay</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <HapticButton variant="outline" onClick={addSection} className="gap-2">
            <Plus className="w-4 h-4" /> Add section
          </HapticButton>
          <div className="flex-1" />
          <HapticButton variant="outline" onClick={saveLocal} className="gap-2">
            <Save className="w-4 h-4" /> Save
          </HapticButton>
          <HapticButton onClick={downloadImage} disabled={busy} className="gap-2 gradient-primary">
            <Download className="w-4 h-4" /> Download
          </HapticButton>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ContractDialog;
