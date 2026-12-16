import { useState, useRef } from 'react';
import { toast } from 'sonner';
import { ImagePlus, X, Loader2 } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';
import { supabase } from '@/integrations/supabase/client';

interface ProductImageUploadProps {
  imageUrl: string | null;
  onImageChange: (url: string | null) => void;
}

export const OriginalProductImageUpload = ({ imageUrl, onImageChange }: ProductImageUploadProps) => {
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      toast.error('Choose a PNG, JPEG, WebP or GIF image.');
      triggerHaptic('error');
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Choose an image smaller than 5 MB.');
      triggerHaptic('error');
      return;
    }

    setIsUploading(true);
    triggerHaptic('light');

    try {
      // Generate unique filename
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) throw new Error('Sign in to upload an image.');
      const fileExt = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' } as Record<string, string>)[file.type];
      const filePath = `${user.id}/products/${crypto.randomUUID()}.${fileExt}`;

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
      toast.error(error instanceof Error ? error.message : 'Could not upload the image.');
      triggerHaptic('error');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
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
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={handleFileSelect}
        className="hidden"
      />
    </div>
  );
};
