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

// Play button click sound
const clickSoundUrl = 'https://www.soundjay.com/buttons/sounds/button-09a.mp3';
let clickAudio: HTMLAudioElement | null = null;

export const playClickSound = () => {
  try {
    if (!clickAudio) {
      clickAudio = new Audio(clickSoundUrl);
      clickAudio.volume = 0.3;
    }
    clickAudio.currentTime = 0;
    clickAudio.play().catch(() => {});
  } catch {
    // Silent fail
  }
};

// Combined haptic + sound feedback
export const playButtonFeedback = () => {
  playHaptic('light');
  playClickSound();
};
