import { Component, type ErrorInfo, type ReactNode } from "react";

interface State {
  error: Error | null;
}

/** Keeps a rendering error from blanking the whole screen: shows what went wrong and a reload button. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("The Auction Desk crashed:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="empty" role="alert">
        <h2>The desk jammed.</h2>
        <p>Something went wrong while drawing the screen: {this.state.error.message}</p>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>
          Reload the desk
        </button>
      </div>
    );
  }
}
