// Haptic feedback is optional; unsupported or restricted browser APIs must
// never interrupt the actual button handler or a completed operation.
const vibrate = (pattern: number | number[]) => {
  try { if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern); } catch { /* no haptic hardware / browser restriction */ }
};
export const playHaptic = (style: 'light' | 'medium' | 'heavy' = 'light') => {
  const durations = { light: 10, medium: 25, heavy: 50 };
  vibrate(durations[style]);
};
export const playButtonFeedback = () => playHaptic('light');
export const triggerHaptic = (style: 'light' | 'medium' | 'heavy' | 'success' | 'error' = 'light') => {
  const patterns: Record<string, number | number[]> = { light: 10, medium: 25, heavy: 50, success: [10, 50, 10], error: [50, 50, 50] };
  vibrate(patterns[style]);
};
export const playClickSound = () => {};
