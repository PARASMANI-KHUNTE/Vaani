import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@/lib/theme-context";
import { AuthProvider } from "@/lib/auth-context";
import { BrowserRouter } from "react-router-dom";
import App from "@/App";
import { ErrorBoundary } from "@/components/error-boundary";
import "@/globals.css";

// Google OAuth client ID removed from frontend for security.
// Authentication flows through backend-only OAuth with PKCE.
// Google Client ID stays on server only (env.GOOGLE_CLIENT_ID).

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  </ErrorBoundary>
);