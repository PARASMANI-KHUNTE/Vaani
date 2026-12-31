import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { secureStorage } from "@/lib/secure-storage";

type BackendSession = {
  backendAccessToken: string;
  backendRefreshToken?: string;
  backendUser: {
    _id: string;
    name: string;
    email: string;
    avatar: string | null;
    lastSeen?: string | null;
  };
};

type AuthContextValue = {
  session: BackendSession | null;
  status: "loading" | "authenticated" | "unauthenticated";
  login: () => Promise<void>;
  logout: () => void;
  enableSessionMode: () => void;
  disableSessionMode: () => void;
  isSessionMode: boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const normalizeSession = (
  accessToken: string,
  refreshToken: string | undefined,
  user: BackendSession["backendUser"]
): BackendSession => ({
  backendAccessToken: accessToken,
  backendRefreshToken: refreshToken,
  backendUser: {
    _id: user._id,
    name: user.name,
    email: user.email,
    avatar: user.avatar,
    lastSeen: user.lastSeen || null,
  },
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [status, setStatus] = useState<"loading" | "authenticated" | "unauthenticated">("loading");
  const [session, setSession] = useState<BackendSession | null>(null);
  const [isSessionMode, setIsSessionMode] = useState(false);
  const sessionRef = useRef<BackendSession | null>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  // Let the API client transparently refresh expired access tokens.
  useEffect(() => {
    // No auth refresh handler needed for this minimal setup
  }, []);

  useEffect(() => {
    const bootstrap = async () => {
      setIsSessionMode(secureStorage.isSessionMode());

      let accessToken: string | undefined;
      let refreshToken: string | undefined;

      // Handle backend OAuth callback redirect (/auth/callback#token=...&refreshToken=...)
      if (window.location.pathname === "/auth/callback" && window.location.hash) {
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
        const callbackToken = hashParams.get("token");
        const callbackRefreshToken = hashParams.get("refreshToken") || undefined;

        window.history.replaceState({}, "", "/");

        if (callbackToken) {
          accessToken = callbackToken;
          refreshToken = callbackRefreshToken;
        }
      }

      if (!accessToken) {
        const storedSession = secureStorage.get<BackendSession>();
        accessToken = storedSession?.backendAccessToken;
        refreshToken = storedSession?.backendRefreshToken;
      }

      if (!accessToken) {
        setStatus("unauthenticated");
        return;
      }

      try {
        const response = await fetch(`${import.meta.env.VITE_API_URL || ""}/auth/me`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        });

        if (!response.ok) {
          throw new Error("Session validation failed");
        }

        const me = await response.json();
        if (!me?.user?._id) {
          throw new Error("Invalid session user payload");
        }

        const normalizedSession = normalizeSession(accessToken, refreshToken, me.user);
        sessionRef.current = normalizedSession;
        setSession(normalizedSession);
        secureStorage.set(normalizedSession);
        setStatus("authenticated");
      } catch {
        sessionRef.current = null;
        secureStorage.remove();
        setSession(null);
        setStatus("unauthenticated");
      }
    };

    void bootstrap();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      status,
      login: async () => {
        // Redirect to backend Google OAuth startpoint
        const apiBaseUrl = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
        window.location.href = `${apiBaseUrl}/auth/google/start`;
      },
      logout: () => {
        const currentSession = sessionRef.current;
        const token = currentSession?.backendAccessToken;
        const refreshToken = currentSession?.backendRefreshToken;
        const endpoint = token ? localStorage.getItem("webPushEndpoint") : null;

        if (token && endpoint) {
          // Could call unregisterPushToken here if needed
          localStorage.removeItem("webPushEndpoint");
        }
        if (refreshToken) {
          // Could call revokeSession here if needed
        }

        sessionRef.current = null;
        secureStorage.remove();
        setSession(null);
        setStatus("unauthenticated");
      },
      enableSessionMode: () => {
        secureStorage.enableSessionMode();
        setIsSessionMode(true);
      },
      disableSessionMode: () => {
        secureStorage.disableSessionMode();
        setIsSessionMode(false);
      },
      isSessionMode,
    }),
    [session, status, isSessionMode]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
};