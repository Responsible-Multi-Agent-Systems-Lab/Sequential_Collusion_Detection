import React from "react";
import ReactDOM from "react-dom/client";

import App from "./App";
import Demo from "./Demo";
import ErrorBoundary from "./ErrorBoundary";
import "./styles.css";

// ?demo=1 opens the hands-free demonstration instead of the interactive desk
const demo = new URLSearchParams(window.location.search).get("demo") === "1";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>{demo ? <Demo /> : <App />}</ErrorBoundary>
  </React.StrictMode>,
);
