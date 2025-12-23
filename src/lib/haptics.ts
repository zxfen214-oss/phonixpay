// Play haptic feedback if supported
export const playHaptic = (style: 'light' | 'medium' | 'heavy' = 'light') => {
  if ('vibrate' in navigator) {
    const durations = {
      light: 10,
      medium: 25,
      heavy: 50,
    };
    navigator.vibrate(durations[style]);
  }
};

// Combined haptic feedback (no sound - haptic only)
export const playButtonFeedback = () => {
  playHaptic('light');
};

// Trigger haptic feedback with different styles
export const triggerHaptic = (style: 'light' | 'medium' | 'heavy' | 'success' | 'error' = 'light') => {
  if ('vibrate' in navigator) {
    const patterns: Record<string, number | number[]> = {
      light: 10,
      medium: 25,
      heavy: 50,
      success: [10, 50, 10],
      error: [50, 50, 50],
    };
    navigator.vibrate(patterns[style]);
  }
};

// Play button click sound (deprecated - kept for compatibility)
export const playClickSound = () => {
  // Sound removed - using haptic only
};
