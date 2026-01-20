import { useState, useRef } from 'react';
import { ImagePlus, X, Loader2 } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';
import { supabase } from '@/integrations/supabase/client';

interface ProductImageUploadProps {
  imageUrl: string | null;
  onImageChange: (url: string | null) => void;
}

export const ProductImageUpload = ({ imageUrl, onImageChange }: ProductImageUploadProps) => {
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      triggerHaptic('error');
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      triggerHaptic('error');
      return;
    }

    setIsUploading(true);
    triggerHaptic('light');

    try {
      // Generate unique filename
      const fileExt = file.name.split('.').pop();
      const fileName = `product_${Date.now()}_${Math.random().toString(36).substr(2, 9)}.${fileExt}`;
      const filePath = `products/${fileName}`;

      // Upload to Supabase storage
      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: false
        });

      if (uploadError) throw uploadError;

      // Get public URL
      const { data: urlData } = supabase.storage
        .from('avatars')
        .getPublicUrl(filePath);

      onImageChange(urlData.publicUrl);
      triggerHaptic('success');
    } catch (error) {
      console.error('Upload error:', error);
      triggerHaptic('error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveImage = () => {
    triggerHaptic('light');
    onImageChange(null);
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Product Image (optional)</p>
      
      {imageUrl ? (
        <div className="relative w-full h-32 rounded-xl overflow-hidden bg-muted group">
          <img 
            src={imageUrl} 
            alt="Product" 
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <HapticButton
              variant="ghost"
              size="icon"
              className="rounded-full bg-white/20 text-white hover:bg-white/30"
              onClick={handleRemoveImage}
            >
              <X className="w-5 h-5" />
            </HapticButton>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className="w-full h-32 rounded-xl border-2 border-dashed border-border hover:border-primary/50 transition-colors flex flex-col items-center justify-center gap-2 text-muted-foreground hover:text-foreground bg-muted/30"
        >
          {isUploading ? (
            <>
              <Loader2 className="w-8 h-8 animate-spin text-primary" />
              <span className="text-sm">Uploading...</span>
            </>
          ) : (
            <>
              <ImagePlus className="w-8 h-8" />
              <span className="text-sm">Upload from gallery</span>
            </>
          )}
        </button>
      )}
      
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileSelect}
        className="hidden"
      />
    </div>
  );
};
