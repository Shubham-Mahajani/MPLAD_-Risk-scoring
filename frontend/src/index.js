import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import { initLang } from "./app/lang";

// Every page change starts at the top (Layout resets scroll on pathname change); stop the browser restoring a stale offset on back/forward.
if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
// evidence.css is imported once, here: importing it from several lazy pages gave mini-css-extract a conflicting order with risk/panel.css and investigations.css.
import "./features/evidence/evidence.css";

// English users render immediately; a saved-Hindi user keeps the HTML boot shell until the Hindi chunk is in (no English flash).
initLang().then(() => {
  ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
});
