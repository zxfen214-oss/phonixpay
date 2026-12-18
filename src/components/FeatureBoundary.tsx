import { Component, type ReactNode } from 'react';
import { HapticButton } from '@/components/HapticButton';

/** A failed lazy chunk/network load must not blank the signed-in wallet. */
export default class FeatureBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="p-8 space-y-4 text-center" role="alert"><p>This screen could not load. Check your connection and reload PhonixPay.</p><HapticButton onClick={() => window.location.reload()}>Reload</HapticButton><p className="text-xs text-muted-foreground">Pending requests keep their original reference when you reload.</p></div>;
  }
}
