import { getPreference, setPreference } from '@/lib/preferences';
// Check if notifications are supported
export const isNotificationSupported = (): boolean => {
  return 'Notification' in window;
};

// Get current permission status
export const getNotificationPermission = (): NotificationPermission | 'unsupported' => {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
};

// Request notification permission
export const requestNotificationPermission = async (): Promise<NotificationPermission | 'unsupported'> => {
  if (!isNotificationSupported()) return 'unsupported';
  
  try {
    const permission = await Notification.requestPermission();
    setPreference('phoenixpay_notifications_asked', 'true');
    return permission;
  } catch (error) {
    console.error('Error requesting notification permission:', error);
    return 'denied';
  }
};

// Check if we should ask for permission
export const shouldAskForPermission = (): boolean => {
  if (!isNotificationSupported()) return false;
  if (Notification.permission !== 'default') return false;
  return !getPreference('phoenixpay_notifications_asked');
};

// Send a notification
export const sendNotification = (title: string, options?: NotificationOptions): void => {
  if (!isNotificationSupported()) return;
  if (Notification.permission !== 'granted') return;

  try {
    const notification = new Notification(title, {
      icon: '/phonixpay-icon.png',
      badge: '/phonixpay-icon.png',
      ...options,
    });

    // Auto-close after 5 seconds
    setTimeout(() => notification.close(), 5000);

    // Play sound on notification
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch (error) {
    console.error('Error sending notification:', error);
  }
};

// Transaction notification helpers
export const notifyTransactionSuccess = (recipient: string, amount: number): void => {
  sendNotification('Transfer Successful', {
    body: `$${amount.toLocaleString()} sent to ${recipient}`,
    tag: 'transaction-success',
    requireInteraction: false,
  });
};

export const notifyTransactionReceived = (sender: string, amount: number): void => {
  sendNotification('Payment Received', {
    body: `You received $${amount.toLocaleString()} from ${sender}`,
    tag: 'transaction-received',
    requireInteraction: true,
  });
};
