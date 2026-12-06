import { Component } from "react";
import { Link } from "react-router-dom";
import { RotateCw, AlertTriangle } from "lucide-react";
import { useLang } from "../app/lang";

/**
 * App-wide render-crash guard. A render error anywhere below shows a calm fallback panel
 * (Retry resets the boundary, Go to Home navigates away) instead of a blank page.
 * Mount with key={location.pathname} so navigating elsewhere also clears the error.
 * Fallback text deliberately reuses existing translation keys only (commonRetry, commonNoAccessGoHome).
 */
class Boundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.reset = this.reset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error("[ErrorBoundary] render crash:", error, info?.componentStack);
  }

  reset() {
    this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const { t } = this.props;
    return (
      <div className="page" role="alert" data-testid="error-boundary">
        <div className="card" style={{ maxWidth: 420, margin: "10vh auto", padding: "var(--sp-6)", display: "flex", flexDirection: "column", alignItems: "center", gap: "var(--sp-4)" }}>
          <AlertTriangle size={36} aria-hidden="true" style={{ color: "var(--accent)" }} />
          <div style={{ display: "flex", gap: "var(--sp-3)", flexWrap: "wrap", justifyContent: "center" }}>
            <button type="button" className="btn btn-primary" onClick={this.reset} data-testid="error-boundary-retry"><RotateCw size={16} aria-hidden="true" /> {t("commonRetry")}</button>
            <Link to="/" className="btn btn-ghost" onClick={this.reset} data-testid="error-boundary-home">{t("commonNoAccessGoHome")}</Link>
          </div>
        </div>
      </div>
    );
  }
}

export default function ErrorBoundary({ children }) {
  const { t } = useLang();
  return <Boundary t={t}>{children}</Boundary>;
}
