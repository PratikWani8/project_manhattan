import React from 'react';
import { ErrorView } from './ErrorView';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  compact?: boolean;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error: Error) {
    // Log minimally without exposing stack traces in the UI
    if (import.meta.env.DEV) {
      console.error('ThreeShots ErrorBoundary caught render error:', error.message);
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <ErrorView
          kind="server_error"
          title="Workspace view encountered a render error"
          description="This section failed to render cleanly, while the rest of ThreeShots remains safe. Try reloading this view or return home."
          compact={this.props.compact}
          onRetry={() => this.setState({ hasError: false })}
        />
      );
    }
    return this.props.children;
  }
}
