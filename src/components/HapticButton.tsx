import { forwardRef } from 'react';
import { Button as ShadcnButton, ButtonProps } from '@/components/ui/button';
import { playButtonFeedback } from '@/lib/haptics';

interface HapticButtonProps extends ButtonProps {
  enableHaptic?: boolean;
}

const HapticButton = forwardRef<HTMLButtonElement, HapticButtonProps>(
  ({ onClick, enableHaptic = true, ...props }, ref) => {
    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (enableHaptic && !props.disabled) {
        playButtonFeedback();
      }
      onClick?.(e);
    };

    return (
      <ShadcnButton
        ref={ref}
        onClick={handleClick}
        {...props}
      />
    );
  }
);

HapticButton.displayName = 'HapticButton';

export { HapticButton };
