import { useState, useRef } from 'react';
import { Camera, Upload, X } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { supabase } from '@/integrations/supabase/client';
import { triggerHaptic } from '@/lib/haptics';

interface ProfilePictureUploadProps {
  currentAvatarUrl?: string;
  username: string;
  userId?: string;
  onUploadComplete: (url: string) => void;
}

const ProfilePictureUpload = ({ currentAvatarUrl, username, userId, onUploadComplete }: ProfilePictureUploadProps) => {
  const [isUploading, setIsUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(currentAvatarUrl || null);
  const [showModal, setShowModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      alert('Please select an image file');
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      alert('Image must be less than 5MB');
      return;
    }

    setIsUploading(true);
    triggerHaptic('light');

    try {
      // Create preview
      const reader = new FileReader();
      reader.onload = (e) => {
        setPreviewUrl(e.target?.result as string);
      };
      reader.readAsDataURL(file);

      // Generate unique filename
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user || (userId && userId !== user.id)) throw new Error('Sign in again to upload your picture.');
      const fileExt = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const fileName = `${user.id}/${crypto.randomUUID()}.${fileExt}`;

      // Upload to Supabase Storage
      const { data, error } = await supabase.storage
        .from('avatars')
        .upload(fileName, file, {
          cacheControl: '3600',
          upsert: false
        });

      if (error) throw error;

      // Get public URL
      const { data: urlData } = supabase.storage
        .from('avatars')
        .getPublicUrl(fileName);

      const publicUrl = urlData.publicUrl;
      
      onUploadComplete(publicUrl);
      triggerHaptic('success');
      setShowModal(false);
    } catch (error) {
      console.error('Upload failed:', error);
      triggerHaptic('error');
      alert('Failed to upload image. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const triggerFileInput = () => {
    fileInputRef.current?.click();
  };

  return (
    <>
      <div className="relative group cursor-pointer" onClick={() => setShowModal(true)}>
        {previewUrl ? (
          <img 
            src={previewUrl} 
            alt="Profile" 
            className="w-16 h-16 rounded-full object-cover border-2 border-primary/20"
          />
        ) : (
          <div className="w-16 h-16 rounded-full gradient-primary flex items-center justify-center">
            <span className="text-2xl font-bold text-primary-foreground">
              {username?.charAt(0).toUpperCase()}
            </span>
          </div>
        )}
        <div className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
          <Camera className="w-6 h-6 text-white" />
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in" onClick={() => setShowModal(false)}>
          <div className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-6 animate-scale-in" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-foreground">Change Profile Picture</h2>
              <HapticButton variant="ghost" size="icon" onClick={() => setShowModal(false)} className="rounded-full">
                <X className="w-5 h-5" />
              </HapticButton>
            </div>

            <div className="flex justify-center">
              {previewUrl ? (
                <img 
                  src={previewUrl} 
                  alt="Profile Preview" 
                  className="w-32 h-32 rounded-full object-cover border-4 border-primary/20"
                />
              ) : (
                <div className="w-32 h-32 rounded-full gradient-primary flex items-center justify-center">
                  <span className="text-5xl font-bold text-primary-foreground">
                    {username?.charAt(0).toUpperCase()}
                  </span>
                </div>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileSelect}
            />

            <HapticButton 
              className="w-full h-12 rounded-xl gradient-primary gap-2"
              onClick={triggerFileInput}
              disabled={isUploading}
            >
              {isUploading ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Upload className="w-5 h-5" />
              )}
              {isUploading ? 'Uploading...' : 'Upload Photo'}
            </HapticButton>
          </div>
        </div>
      )}
    </>
  );
};

export default ProfilePictureUpload;