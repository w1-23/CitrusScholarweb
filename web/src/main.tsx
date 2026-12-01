import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { AuthProvider } from "./lib/auth";
import { ConversationsProvider } from "./lib/conversations";
import { SiteProvider } from "./lib/site";
import "./styles/theme.css";
import "./styles/base.css";
import "./styles/site.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SiteProvider>
      <AuthProvider>
        <ConversationsProvider>
          <App />
        </ConversationsProvider>
      </AuthProvider>
    </SiteProvider>
  </StrictMode>,
);
