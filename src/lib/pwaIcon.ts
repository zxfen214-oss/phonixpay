import { getPreference, setPreference, removePreference, getSessionPreference, setSessionPreference, removeSessionPreference } from '@/lib/preferences';
// PWA Icon Management Utility
// Dynamically updates app icons for PWA home screen

const STORAGE_KEY = 'phoenixpay_custom_icon';
const MANIFEST_BLOB_KEY = 'phoenixpay_manifest_blob';

/**
 * Updates the PWA manifest with a custom icon
 * This creates a dynamic manifest blob URL that overrides the static manifest
 */
export const updatePWAIcon = (iconDataUrl: string | null) => {
  // Clean up any existing blob URL
  const existingBlobUrl = getSessionPreference(MANIFEST_BLOB_KEY);
  if (existingBlobUrl) {
    URL.revokeObjectURL(existingBlobUrl);
    removeSessionPreference(MANIFEST_BLOB_KEY);
  }

  // Update apple-touch-icon link tags
  updateAppleTouchIcon(iconDataUrl);

  // Update favicon
  updateFavicon(iconDataUrl);

  if (!iconDataUrl) {
    // Reset to default manifest
    const manifestLink = document.querySelector('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.setAttribute('href', '/manifest.json');
    }
    return;
  }

  // Create dynamic manifest with custom icon
  const manifest = {
    name: "PhonixPay",
    short_name: "PhonixPay",
    description: "PhonixPay, The best digital payment method in the entire CON Association.",
    start_url: "/",
    display: "standalone",
    background_color: "#0ea5e9",
    theme_color: "#0ea5e9",
    orientation: "portrait",
    icons: [
      {
        src: iconDataUrl,
        sizes: "512x512",
        type: "image/png",
        purpose: "any maskable"
      },
      {
        src: iconDataUrl,
        sizes: "192x192",
        type: "image/png",
        purpose: "any maskable"
      },
      {
        src: iconDataUrl,
        sizes: "180x180",
        type: "image/png",
        purpose: "any maskable"
      }
    ]
  };

  // Create blob URL for the dynamic manifest
  const blob = new Blob([JSON.stringify(manifest)], { type: 'application/json' });
  const blobUrl = URL.createObjectURL(blob);
  
  // Store blob URL for cleanup
  setSessionPreference(MANIFEST_BLOB_KEY, blobUrl);

  // Update manifest link
  let manifestLink = document.querySelector('link[rel="manifest"]');
  if (!manifestLink) {
    manifestLink = document.createElement('link');
    manifestLink.setAttribute('rel', 'manifest');
    document.head.appendChild(manifestLink);
  }
  manifestLink.setAttribute('href', blobUrl);
};

/**
 * Updates the apple-touch-icon for iOS devices
 */
const updateAppleTouchIcon = (iconDataUrl: string | null) => {
  const defaultIcon = '/apple-touch-icon.png';
  const iconUrl = iconDataUrl || defaultIcon;

  // Update existing apple-touch-icon links
  const appleTouchIcons = document.querySelectorAll('link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"]');
  appleTouchIcons.forEach((link) => {
    link.setAttribute('href', iconUrl);
  });

  // If no apple-touch-icon exists, create one
  if (appleTouchIcons.length === 0 && iconDataUrl) {
    const link = document.createElement('link');
    link.setAttribute('rel', 'apple-touch-icon');
    link.setAttribute('sizes', '180x180');
    link.setAttribute('href', iconUrl);
    document.head.appendChild(link);
  }
};

/**
 * Updates the favicon
 */
const updateFavicon = (iconDataUrl: string | null) => {
  const defaultFavicon = '/favicon.png';
  const iconUrl = iconDataUrl || defaultFavicon;

  let favicon = document.querySelector('link[rel="icon"]') as HTMLLinkElement;
  if (favicon) {
    favicon.setAttribute('href', iconUrl);
  }
};

/**
 * Initializes PWA icon from localStorage on app load
 */
export const initializePWAIcon = () => {
  const savedIcon = getPreference(STORAGE_KEY);
  if (savedIcon) {
    updatePWAIcon(savedIcon);
  }
};

/**
 * Saves icon to localStorage and updates PWA
 */
export const saveCustomIcon = (iconDataUrl: string) => {
  setPreference(STORAGE_KEY, iconDataUrl);
  updatePWAIcon(iconDataUrl);
};

/**
 * Removes custom icon and resets to default
 */
export const resetCustomIcon = () => {
  removePreference(STORAGE_KEY);
  updatePWAIcon(null);
};

/**
 * Gets the current custom icon URL from localStorage
 */
export const getCustomIcon = (): string | null => {
  return getPreference(STORAGE_KEY);
};
