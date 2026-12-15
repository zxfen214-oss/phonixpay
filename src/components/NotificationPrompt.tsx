import { useState, useEffect } from 'react';
import { Bell, BellOff, X } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import {
  isNotificationSupported,
  getNotificationPermission,
  requestNotificationPermission,
  shouldAskForPermission,
} from '@/lib/notifications';

const NotificationPrompt = () => {
  const [showPrompt, setShowPrompt] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');

  useEffect(() => {
    const currentPermission = getNotificationPermission();
    setPermission(currentPermission);
    
    // Show prompt after a short delay if we should ask
    if (shouldAskForPermission()) {
      const timer = setTimeout(() => setShowPrompt(true), 2000);
      return () => clearTimeout(timer);
    }
  }, []);

  const handleEnable = async () => {
    const result = await requestNotificationPermission();
    setPermission(result);
    setShowPrompt(false);
  };

  const handleDismiss = () => {
    localStorage.setItem('phoenixpay_notifications_asked', 'true');
    setShowPrompt(false);
  };

  if (!showPrompt || !isNotificationSupported()) return null;

  return (
    <div className="fixed bottom-24 lg:bottom-4 left-4 right-4 md:left-auto md:right-4 md:w-80 z-50 animate-fade-in">
      <div className="glass-card rounded-2xl p-4 shadow-xl border border-primary/20">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Bell className="w-5 h-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold text-foreground text-sm">Enable Notifications</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Get instant alerts when transactions are completed
            </p>
            <div className="flex gap-2 mt-3">
              <HapticButton
                size="sm"
                className="h-8 px-3 text-xs gradient-primary hover:opacity-90"
                onClick={handleEnable}
              >
                Enable
              </HapticButton>
              <HapticButton
                variant="ghost"
                size="sm"
                className="h-8 px-3 text-xs"
                onClick={handleDismiss}
              >
                Not now
              </HapticButton>
            </div>
          </div>
          <HapticButton
            variant="ghost"
            size="icon"
            className="h-6 w-6 -mt-1 -mr-1"
            onClick={handleDismiss}
          >
            <X className="w-4 h-4" />
          </HapticButton>
        </div>
      </div>
    </div>
  );
};

export default NotificationPrompt;

// Notification toggle for settings
export const NotificationToggle = () => {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');

  useEffect(() => {
    setPermission(getNotificationPermission());
  }, []);

  const handleToggle = async () => {
    if (permission === 'granted') {
      // Can't revoke programmatically, inform user
      alert('To disable notifications, please update your browser settings for this site.');
    } else {
      const result = await requestNotificationPermission();
      setPermission(result);
    }
  };

  if (!isNotificationSupported()) return null;

  return (
    <HapticButton
      variant="ghost"
      size="icon"
      onClick={handleToggle}
      className="rounded-full"
      title={permission === 'granted' ? 'Notifications enabled' : 'Enable notifications'}
    >
      {permission === 'granted' ? (
        <Bell className="w-5 h-5 text-primary" />
      ) : (
        <BellOff className="w-5 h-5" />
      )}
    </HapticButton>
  );
};
