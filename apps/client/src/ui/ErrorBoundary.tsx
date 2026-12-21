import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportError } from '../diag';

/** Catches render errors of a subtree, records them and shows a fallback instead of a blank page (P14.14). */
export class ErrorBoundary extends Component<{ name: string; fallback: (retry: () => void) => ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    reportError(this.props.name, error);
    if (info.componentStack) console.error(info.componentStack);
  }
  retry = () => this.setState({ failed: false });
  render() {
    return this.state.failed ? this.props.fallback(this.retry) : this.props.children;
  }
}
