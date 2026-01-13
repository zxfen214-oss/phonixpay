import { useState, useRef } from 'react';
import { Smartphone, Upload, Check, RotateCcw } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { saveCustomIcon, resetCustomIcon } from '@/lib/pwaIcon';

interface AppIconUploadProps {
  currentIconUrl?: string;
  onIconChange: (url: string | null) => void;
}

const AppIconUpload = ({ currentIconUrl, onIconChange }: AppIconUploadProps) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file');
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image must be less than 5MB');
      return;
    }

    setIsProcessing(true);

    // Create preview and process image
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        // Create a canvas to resize/crop the image to a square
        const canvas = document.createElement('canvas');
        const size = 512; // Standard app icon size
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        if (ctx) {
          // Calculate crop dimensions for square
          const minDim = Math.min(img.width, img.height);
          const sx = (img.width - minDim) / 2;
          const sy = (img.height - minDim) / 2;

          // Draw cropped and resized image
          ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
          
          const processedUrl = canvas.toDataURL('image/png');
          setPreviewUrl(processedUrl);
        }
        setIsProcessing(false);
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    if (previewUrl) {
      // Save to localStorage and update PWA manifest/icons
      saveCustomIcon(previewUrl);
      onIconChange(previewUrl);
      toast.success('App icon updated! Re-add the app to your home screen to see the new icon.');
      setIsModalOpen(false);
      setPreviewUrl(null);
    }
  };

  const handleReset = () => {
    // Reset custom icon and restore defaults
    resetCustomIcon();
    onIconChange(null);
    setPreviewUrl(null);
    toast.success('App icon reset to default. Re-add the app to see the change.');
    setIsModalOpen(false);
  };

  const triggerFileInput = () => {
    fileInputRef.current?.click();
  };

  const displayIcon = previewUrl || currentIconUrl;

  return (
    <>
      <HapticButton
        variant="ghost"
        className="w-full h-16 rounded-xl glass-card flex items-center justify-between px-4"
        onClick={() => setIsModalOpen(true)}
      >
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center overflow-hidden">
            {currentIconUrl ? (
              <img src={currentIconUrl} alt="App icon" className="w-full h-full object-cover" />
            ) : (
              <Smartphone className="w-5 h-5 text-primary" />
            )}
          </div>
          <div className="text-left">
            <p className="font-medium text-foreground">App Icon</p>
            <p className="text-sm text-muted-foreground">
              {currentIconUrl ? 'Custom icon set' : 'Customize home screen icon'}
            </p>
          </div>
        </div>
        <Upload className="w-5 h-5 text-muted-foreground" />
      </HapticButton>

      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Customize App Icon</DialogTitle>
            <DialogDescription>
              Upload an image to use as your home screen app icon
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6 py-4">
            {/* Icon Preview */}
            <div className="flex justify-center">
              <div className="relative">
                <div 
                  className="w-24 h-24 rounded-2xl bg-muted border-2 border-dashed border-border flex items-center justify-center overflow-hidden cursor-pointer transition-all hover:border-primary"
                  onClick={triggerFileInput}
                >
                  {isProcessing ? (
                    <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                  ) : displayIcon ? (
                    <img src={displayIcon} alt="App icon preview" className="w-full h-full object-cover" />
                  ) : (
                    <Upload className="w-8 h-8 text-muted-foreground" />
                  )}
                </div>
                {displayIcon && !isProcessing && (
                  <div className="absolute -bottom-2 -right-2 w-6 h-6 rounded-full bg-success flex items-center justify-center">
                    <Check className="w-4 h-4 text-success-foreground" />
                  </div>
                )}
              </div>
            </div>

            {/* Simulated Home Screen Preview */}
            <div className="bg-gradient-to-b from-muted to-muted/50 rounded-2xl p-6">
              <p className="text-xs text-center text-muted-foreground mb-4">Preview on home screen</p>
              <div className="flex justify-center gap-6">
                <div className="flex flex-col items-center gap-1">
                  <div className="w-14 h-14 rounded-xl bg-muted-foreground/20" />
                  <span className="text-[10px] text-muted-foreground">App</span>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <div className="w-14 h-14 rounded-xl overflow-hidden shadow-lg">
                    {displayIcon ? (
                      <img src={displayIcon} alt="PhonixPay" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full gradient-primary flex items-center justify-center">
                        <span className="text-white font-bold text-lg">P</span>
                      </div>
                    )}
                  </div>
                  <span className="text-[10px] text-foreground font-medium">PhonixPay</span>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <div className="w-14 h-14 rounded-xl bg-muted-foreground/20" />
                  <span className="text-[10px] text-muted-foreground">App</span>
                </div>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileSelect}
            />

            {/* Action Buttons */}
            <div className="flex gap-3">
              <HapticButton
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={triggerFileInput}
              >
                <Upload className="w-4 h-4 mr-2" />
                Choose Image
              </HapticButton>
              
              {previewUrl && (
                <HapticButton
                  className="flex-1 h-12 rounded-xl gradient-primary text-primary-foreground"
                  onClick={handleSave}
                >
                  <Check className="w-4 h-4 mr-2" />
                  Save
                </HapticButton>
              )}
            </div>

            {currentIconUrl && !previewUrl && (
              <HapticButton
                variant="ghost"
                className="w-full h-10 text-destructive hover:text-destructive"
                onClick={handleReset}
              >
                <RotateCcw className="w-4 h-4 mr-2" />
                Reset to Default
              </HapticButton>
            )}

            <div className="text-xs text-center text-muted-foreground space-y-1">
              <p>For best results, use a square image (512×512 recommended)</p>
              <p className="text-primary/80">
                After saving, re-add the app to your home screen to see the new icon
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default AppIconUpload;
