import React, {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

class RootErrorBoundary extends React.Component<
  React.PropsWithChildren,
  { hasError: boolean; message: string }
> {
  constructor(props: React.PropsWithChildren) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error?.stack || error?.message || 'Unknown render error',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <pre
          style={{
            minHeight: '100vh',
            margin: 0,
            padding: '24px',
            whiteSpace: 'pre-wrap',
            background: '#111',
            color: '#f5f5f5',
            fontFamily: 'Consolas, monospace',
          }}
        >
          {this.state.message}
        </pre>
      );
    }

    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>,
);
