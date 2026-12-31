import { Suspense, lazy } from "react";
import { Route, Routes, Navigate } from "react-router-dom";
import { useAuth } from "@/lib/auth-context";

const ChatShell = lazy(() => import("@/components/chat-shell").then((m) => ({ default: m.ChatShell })));
const MobileAuthPage = lazy(() => import("@/pages/mobile-auth-page").then((m) => ({ default: m.MobileAuthPage })));
const ExplorePage = lazy(() => import("@/pages/explore-page").then((m) => ({ default: m.ExplorePage })));
const GroupInfoPage = lazy(() => import("@/pages/group-info-page").then((m) => ({ default: m.GroupInfoPage })));
const GroupInvitePage = lazy(() => import("@/pages/group-invite-page").then((m) => ({ default: m.GroupInvitePage })));
const MyProfilePage = lazy(() => import("@/pages/my-profile-page").then((m) => ({ default: m.MyProfilePage })));
const NotFoundPage = lazy(() => import("@/pages/not-found-page").then((m) => ({ default: m.NotFoundPage })));
const SharedProfilePage = lazy(() => import("@/pages/shared-profile-page").then((m) => ({ default: m.SharedProfilePage })));
const LandingPage = lazy(() => import("@/pages/landing-page"));
const DocsPage = lazy(() => import("@/pages/docs-page"));
const BlockedUsersPage = lazy(() => import("@/pages/blocked-users-page").then((m) => ({ default: m.BlockedUsersPage })));
const SettingsPage = lazy(() => import("@/pages/settings-page").then((m) => ({ default: m.SettingsPage })));

const PageFallback = () => (
  <div className="flex h-dvh items-center justify-center bg-canvas">
    <div className="flex flex-col items-center gap-4">
      <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-brand/20 border-t-brand" />
      <span className="text-[11px] font-bold uppercase tracking-[0.24em] text-faint">Loading</span>
    </div>
  </div>
);

const ChatApp = () => <ChatShell />;

export default function App() {
  const { status, session } = useAuth();
  
  if (status === "loading") {
    return <PageFallback />;
  }
  
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route
          path="/landing"
          element={session?.backendAccessToken ? <Navigate to="/" replace /> : <LandingPage />}
        />
        <Route
          path="/"
          element={
            session?.backendAccessToken ? <ChatApp /> : <Navigate to="/landing" replace />
          }
        />
        <Route
          path="/explore"
          element={
            session?.backendAccessToken ? <ExplorePage /> : <Navigate to="/landing" replace />
          }
        />
        <Route
          path="/groups/join/:token"
          element={
            session?.backendAccessToken ? <GroupInvitePage /> : <Navigate to="/landing" replace />
          }
        />
        <Route
          path="/auth/callback"
          element={
            session?.backendAccessToken ? <Navigate to="/" replace /> : <Navigate to="/landing" replace />
          }
        />
        <Route path="/mobile-auth" element={<MobileAuthPage />} />
        <Route path="/settings" element={session?.backendAccessToken ? <SettingsPage /> : <Navigate to="/landing" replace />} />
        <Route path="/settings/blocked" element={session?.backendAccessToken ? <BlockedUsersPage /> : <Navigate to="/landing" replace />} />
        <Route path="/me/profile" element={session?.backendAccessToken ? <MyProfilePage /> : <Navigate to="/landing" replace />} />
        <Route path="/profile/:username" element={session?.backendAccessToken ? <SharedProfilePage /> : <Navigate to="/landing" replace />} />
        <Route path="/profile/user/:userId" element={session?.backendAccessToken ? <SharedProfilePage /> : <Navigate to="/landing" replace />} />
        <Route path="/group/:chatId" element={<GroupInfoPage />} />
        <Route path="/docs" element={<DocsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
