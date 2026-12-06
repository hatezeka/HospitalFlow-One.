import { Component, type ErrorInfo, type ReactNode } from 'react';

import { ErrorState } from '@/design-system/components/StateViews';

type Props = {
  readonly children: ReactNode;
  /** Hook for future crash reporting. Must not forward patient data. */
  readonly onError?: (error: Error, info: ErrorInfo) => void;
};
type State = { readonly failed: boolean };

/**
 * Contains render errors to the subtree and offers a retry. The error itself
 * is never rendered: messages can contain data the user should not see.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError?.(error, info);
  }

  private retry = () => this.setState({ failed: false });

  render() {
    if (this.state.failed) return <ErrorState onRetry={this.retry} testID="app-error-boundary" />;
    return this.props.children;
  }
}
