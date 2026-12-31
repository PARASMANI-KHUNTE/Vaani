"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { GoogleLogin } from "@react-oauth/google";
import type { CredentialResponse } from "@react-oauth/google";
import { useNavigate } from "react-router-dom";
import { Compass, MailCheck, MailMinus, MessageSquare, Settings, Sparkles, Trash2, UserRound } from "lucide-react";
import { ChatWindow } from "@/components/ChatWindow/ChatWindow";
import { ConfirmDialog, AlertDialog } from "@/components/confirm-dialog";
import { NotificationToastStack } from "@/components/notification-toast-stack";
import { Sidebar } from "@/components/Sidebar/Sidebar";
import { Toast } from "@/components/toast";
import { KeyboardShortcutsHint, useAppKeyboardShortcuts } from "@/components/keyboard-shortcuts";
import { useChatData } from "@/hooks/use-chat-data";
import { NewChatModal } from "@/components/new-chat-modal";
import { useAuth } from "@/lib/auth-context";
import { useChatStore } from "@/store/chat-store";
import { NavHeader } from "@/components/nav-header";
import { useLocalStorageBoolean } from "@/hooks/use-local-storage-boolean";
import { cn } from "@/lib/utils";

export const ChatShell = () => {
  const navigate = useNavigate();
  const { session, status, login } = useAuth();
  const selectedChatId = useChatStore((state) => state.selectedChatId);
  const selectChat = useChatStore((state) => state.selectChat);
  const notifications = useChatStore((state) => state.notifications);
  const typingByChat = useChatStore((state) => state.typingByChat);
  const onlineUserIds = useChatStore((state) => state.onlineUserIds);
  const markNotificationRead = useChatStore((state) => state.markNotificationRead);
  const [searchTerm, setSearchTerm] = useState("");
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedChatIds, setSelectedChatIds] = useState<string[]>([]);
  const [notificationToneEnabled] = useLocalStorageBoolean("notificationToneEnabled", true);
  const [isNewChatModalOpen, setIsNewChatModalOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useLocalStorageBoolean("sidebarCollapsed", false);
  const debouncedSearch = searchTerm.trim().toLowerCase();

  // Enable keyboard shortcuts
  useAppKeyboardShortcuts();

  // Listen for open-new-chat event
  useEffect(() => {
    const handleOpenNewChat = () => setIsNewChatModalOpen(true);
    window.addEventListener("open-new-chat", handleOpenNewChat);
    return () => window.removeEventListener("open-new-chat", handleOpenNewChat);
  }, []);

  const {
    chats,
    messages,
    isLoadingChats,
    isLoadingMessages,
    isLoadingOlder,
    hasMoreMessages,
    loadOlderMessages,
    isLoadingMoreChats,
    hasMoreChats,
    loadMoreChats,
    error,
    clearError,
    sendChatMessage,
    sendMediaMessage,
    notifyTyping,
    deleteChatMessage,
    editChatMessage,
    forwardChatMessage,
    toggleReaction,
    deleteSelectedChat,
    markSelectedChatRead,
    markSelectedChatUnread,
    clearSelectedChatMessages,
    mediaTransfer,
    retryLastMediaUpload,
    cancelMediaUpload,
    dismissMediaTransfer,
    startChatWithUser,
    createGroupConversation,
    leaveGroupConversation: leaveGroup,
  } = useChatData({
    token: session?.backendAccessToken,
    currentUserId: session?.backendUser?._id,
  });

  const filteredChats = useMemo(() => {
    const source = debouncedSearch
      ? chats.filter((chat) => {
          const label = chat.isGroup ? chat.groupName || "" : chat.otherParticipant?.name || "";
          return label.toLowerCase().includes(debouncedSearch);
        })
      : chats;

    return [...source].sort((a, b) => {
      const aTime = new Date(a.lastMessage?.createdAt || a.updatedAt || a.createdAt).getTime();
      const bTime = new Date(b.lastMessage?.createdAt || b.updatedAt || b.createdAt).getTime();
      return bTime - aTime;
    });
  }, [chats, debouncedSearch]);

  const activeChat = chats.find((chat) => chat._id === selectedChatId) || null;
  const activeTypers = selectedChatId ? typingByChat[selectedChatId] || [] : [];
  const typingLabel = !activeTypers.length
    ? null
    : activeTypers.length === 1
      ? `${activeTypers[0].userName} is typing...`
      : `${activeTypers[0].userName} and ${activeTypers.length - 1} other${activeTypers.length - 1 === 1 ? "" : "s"} are typing...`;
  const isActiveUserOnline = activeChat
    ? !activeChat.isGroup && onlineUserIds.includes(activeChat.otherParticipant?._id || "")
    : false;
  const totalUnread = chats.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
  const selectedChats = useMemo(
    () => filteredChats.filter((chat) => selectedChatIds.includes(chat._id)),
    [filteredChats, selectedChatIds]
  );

  useEffect(() => {
    if (!selectedChatIds.length) {
      return;
    }
    const visibleIdSet = new Set(filteredChats.map((chat) => chat._id));
    const nextSelectedIds = selectedChatIds.filter((chatId) => visibleIdSet.has(chatId));
    if (nextSelectedIds.length !== selectedChatIds.length) {
      setSelectedChatIds(nextSelectedIds);
    }
  }, [filteredChats, selectedChatIds]);
  const handleGoogleLoginSuccess = useCallback(
    () => {
      login();
    },
    [login]
  );

  const handleGoogleLoginError = useCallback(() => {
    console.error("Google sign-in failed");
  }, []);

  const handleBulkMarkRead = useCallback(async () => {
    await Promise.allSettled(selectedChatIds.map(async (chatId) => markSelectedChatRead(chatId)));
    setSelectedChatIds([]);
    setIsSelectionMode(false);
  }, [markSelectedChatRead, selectedChatIds]);

  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteInfo, setBulkDeleteInfo] = useState({ groupCount: 0, dmCount: 0 });
  const [bulkDeleteComplete, setBulkDeleteComplete] = useState(false);

  const handleBulkMarkUnread = useCallback(async () => {
    await Promise.allSettled(selectedChatIds.map(async (chatId) => markSelectedChatUnread(chatId)));
    setSelectedChatIds([]);
    setIsSelectionMode(false);
  }, [markSelectedChatUnread, selectedChatIds]);

  const handleBulkDelete = useCallback(async () => {
    const deletableIds = selectedChats.filter((chat) => !chat.isGroup).map((chat) => chat._id);
    const groupCount = selectedChats.length - deletableIds.length;

    if (groupCount > 0) {
      setBulkDeleteInfo({ groupCount, dmCount: deletableIds.length });
      setBulkDeleteOpen(true);
      return;
    }
    if (deletableIds.length === 0) {
      return;
    }

    await Promise.allSettled(deletableIds.map(async (chatId) => deleteSelectedChat(chatId)));
    setSelectedChatIds([]);
    setIsSelectionMode(false);
    setBulkDeleteComplete(true);
  }, [deleteSelectedChat, selectedChats]);

  if (status === "loading") {
    return (
      <div className="flex h-full w-full items-center justify-center bg-canvas">
        <div className="flex flex-col items-center gap-4">
          <div className="relative flex h-12 w-12 items-center justify-center">
            <span className="absolute inset-0 rounded-2xl bg-brand/10" />
            <span className="absolute inset-0 animate-spin rounded-2xl border-2 border-brand/25 border-t-brand" />
            <MessageSquare className="relative h-5 w-5 text-brand" />
          </div>
          <p className="text-sm font-medium text-muted">Loading your workspace...</p>
        </div>
      </div>
    );
  }

  if (!session?.backendAccessToken) {
    return (
      <section className="relative flex h-full w-full items-center justify-center overflow-hidden bg-canvas p-6">
        <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-brand/15 blur-[100px]" />
        <div className="pointer-events-none absolute -bottom-24 -right-16 h-80 w-80 rounded-full bg-accent/10 blur-[110px]" />

        <div className="surface-elevated relative w-full max-w-md rounded-3xl border-line/80 p-8 text-center">
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-brand/10 text-brand ring-1 ring-brand/15">
            <Sparkles className="h-8 w-8" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-fg">Welcome to LinkUp</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            A secure workspace for professional real-time collaboration. Sign in to access your groups and directory.
          </p>
          <div className="mt-8 flex justify-center">
            <GoogleLogin
              theme={document.documentElement.classList.contains("dark") ? "filled_black" : "outline"}
              shape="rectangular"
              size="large"
              text="continue_with"
              logo_alignment="center"
              width="100%"
              onSuccess={handleGoogleLoginSuccess}
              onError={handleGoogleLoginError}
            />
          </div>
          <p className="mt-6 text-xs font-medium text-faint">Enterprise-grade end-to-end security.</p>
        </div>
      </section>
    );
  }

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-canvas text-fg">
      {error ? (
        <Toast
          message={error}
          onDismiss={() => {
            if (error) clearError();
          }}
        />
      ) : null}

      
      <NotificationToastStack 
        notifications={notifications} 
        notificationToneEnabled={notificationToneEnabled} 
        onOpenChat={(chatId) => { if (chatId) selectChat(chatId); }} 
        onMarkRead={markNotificationRead} 
      />

      <NavHeader title="Messages" showNav={true} />

      {isSelectionMode && selectedChatIds.length > 0 && (
        <div className="z-40 flex shrink-0 items-center justify-between border-b border-brand/15 bg-brand/[0.06] px-4 py-2 sm:px-6">
          <span className="text-xs font-bold text-brand">{selectedChatIds.length} <span className="hidden xs:inline">selected</span></span>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => void handleBulkMarkRead()} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-2 text-xs font-semibold text-muted shadow-sm transition-colors hover:bg-subtle hover:text-fg sm:px-3" title="Mark as read"><MailCheck className="h-4 w-4 sm:h-3.5 sm:w-3.5" /><span className="hidden sm:inline">Read</span></button>
            <button type="button" onClick={() => void handleBulkMarkUnread()} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-2 text-xs font-semibold text-muted shadow-sm transition-colors hover:bg-subtle hover:text-fg sm:px-3" title="Mark as unread"><MailMinus className="h-4 w-4 sm:h-3.5 sm:w-3.5" /><span className="hidden sm:inline">Unread</span></button>
            <button type="button" onClick={() => void handleBulkDelete()} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-rose-500/20 bg-rose-500/5 px-2 text-xs font-semibold text-rose-600 shadow-sm transition-colors hover:bg-rose-500/10 dark:text-rose-400 sm:px-3" title="Delete"><Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" /><span className="hidden sm:inline">Delete</span></button>
          </div>
        </div>
      )}

      <main className="flex min-h-0 flex-1 overflow-hidden">
        {/* Sidebar */}
        <div className={cn(
          "h-full shrink-0 border-r border-line transition-all duration-200",
          selectedChatId ? "hidden md:flex" : "flex",
          isSidebarCollapsed ? "w-[68px]" : "w-full md:w-80 lg:w-96"
        )}>
          <Sidebar
            chats={filteredChats}
            selectedChatId={selectedChatId}
            onSelectChat={selectChat}
            onDeleteChat={(chatId) => void deleteSelectedChat(chatId)}
            onClearChatMessages={(chatId) => void clearSelectedChatMessages(chatId)}
            onMarkChatRead={(chatId) => void markSelectedChatRead(chatId)}
            onMarkChatUnread={(chatId) => void markSelectedChatUnread(chatId)}
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
            isLoading={isLoadingChats}
            hasMoreChats={hasMoreChats}
            isLoadingMoreChats={isLoadingMoreChats}
            onLoadMoreChats={() => void loadMoreChats()}
            onlineUserIds={onlineUserIds}
            selectedChatIds={selectedChatIds}
            onSelectChats={setSelectedChatIds}
            isSelectionMode={isSelectionMode}
            onToggleSelectionMode={() => {
              setIsSelectionMode(!isSelectionMode);
              if (isSelectionMode) setSelectedChatIds([]);
            }}
            onOpenNewChat={() => setIsNewChatModalOpen(true)}
            isCollapsed={isSidebarCollapsed}
            onCollapse={() => setIsSidebarCollapsed(true)}
            onExpand={() => setIsSidebarCollapsed(false)}
          />
        </div>
        
        {/* Chat Area */}
        <div className={cn("h-full min-w-0 flex-1", !selectedChatId ? "hidden md:block" : "block")}>
          {selectedChatId && !activeChat && isLoadingChats ? (
            <div className="flex h-full w-full items-center justify-center bg-canvas">
              <div className="flex flex-col items-center gap-3">
                <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-brand/25 border-t-brand" />
                <p className="text-xs font-medium text-muted">Opening conversation...</p>
              </div>
            </div>
          ) : (
            <ChatWindow
              chat={activeChat}
              messages={messages}
              currentUserId={session.backendUser?._id}
              isLoading={isLoadingMessages}
              isLoadingOlder={isLoadingOlder}
              hasMoreMessages={hasMoreMessages}
              onLoadOlderMessages={loadOlderMessages}
              onSendMessage={sendChatMessage}
              onSendMedia={sendMediaMessage}
              onTyping={notifyTyping}
              onDeleteMessage={deleteChatMessage}
              onEditMessage={editChatMessage}
              onForwardMessage={forwardChatMessage}
              chats={chats}
              onReact={toggleReaction}
              onBack={selectedChatId ? () => selectChat(null) : undefined}
              onClose={selectedChatId ? () => selectChat(null) : undefined}
              isOnline={isActiveUserOnline}
              onlineUserIds={onlineUserIds}
              typingLabel={typingLabel}
              onOpenUserProfile={(user) => navigate(`/profile/user/${user._id}`)}
              mediaTransfer={mediaTransfer}
              onRetryMedia={retryLastMediaUpload}
              onCancelMedia={cancelMediaUpload}
              onDismissMedia={dismissMediaTransfer}
              onLeaveGroup={async (chatId) => {
                await leaveGroup(chatId);
                selectChat(null);
              }}
              onOpenGroupInfo={(chatId) => navigate(`/group/${chatId}`)}
              onClearChat={(chatId) => clearSelectedChatMessages(chatId)}
              onOpenNewChat={() => setIsNewChatModalOpen(true)}
              navigate={navigate}
            />
          )}
        </div>
      </main>

      {/* Bottom Navigation for Mobile */}
      {!selectedChatId && (
        <nav className="z-50 flex shrink-0 items-center justify-around border-t border-line bg-surface/85 pb-safe pt-1.5 backdrop-blur-xl supports-[backdrop-filter]:bg-surface/70 sm:hidden">
          <button
            type="button"
            className="flex flex-col items-center gap-1 rounded-xl px-4 py-1.5 text-brand transition-all"
            aria-current="page"
          >
            <div className="relative">
              <MessageSquare className="h-6 w-6" />
              {totalUnread > 0 && (
                <span className="absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand px-1 text-[9px] font-bold leading-none text-white ring-2 ring-surface">
                  {totalUnread > 99 ? "99+" : totalUnread}
                </span>
              )}
            </div>
            <span className="text-[10px] font-bold tracking-tight">Chats</span>
          </button>
          <button
            onClick={() => navigate("/explore")}
            className="flex flex-col items-center gap-1 rounded-xl px-4 py-1.5 text-faint transition-all hover:text-fg active:scale-95"
          >
            <Compass className="h-6 w-6" />
            <span className="text-[10px] font-bold tracking-tight">Explore</span>
          </button>
            <button
              onClick={login}
              className="flex flex-col items-center gap-1 rounded-xl px-4 py-1.5 text-faint transition-all hover:text-fg active:scale-95 bg-brand text-fx"
            >
              <img src="/google.svg" alt="Google" className="h-4 w-4" />{" "}
              <span className="text-[10px] font-bold tracking-tight">Google</span>
            </button>
          <button
            onClick={() => navigate("/me/profile")}
            className="flex flex-col items-center gap-1 rounded-xl px-4 py-1.5 text-faint transition-all hover:text-fg active:scale-95"
          >
            <UserRound className="h-6 w-6" />
            <span className="text-[10px] font-bold tracking-tight">Profile</span>
          </button>
          <button
            onClick={() => navigate("/settings")}
            className="flex flex-col items-center gap-1 rounded-xl px-4 py-1.5 text-faint transition-all hover:text-fg active:scale-95"
          >
            <Settings className="h-6 w-6" />
            <span className="text-[10px] font-bold tracking-tight">Settings</span>
          </button>
        </nav>
      )}

      <NewChatModal
        isOpen={isNewChatModalOpen}
        onClose={() => setIsNewChatModalOpen(false)}
        onStartChat={startChatWithUser}
        onCreateGroup={createGroupConversation}
        token={session?.backendAccessToken}
      />

      <ConfirmDialog
        isOpen={bulkDeleteOpen}
        title="Delete Chats"
        message={`${bulkDeleteInfo.groupCount} group chat(s) were skipped. Leave group first to remove them. Delete ${bulkDeleteInfo.dmCount} direct message(s)?`}
        variant="danger"
        confirmLabel="Delete"
        onConfirm={async () => {
          const deletableIds = selectedChats.filter((chat) => !chat.isGroup).map((chat) => chat._id);
          await Promise.allSettled(deletableIds.map(async (chatId) => deleteSelectedChat(chatId)));
          setSelectedChatIds([]);
          setIsSelectionMode(false);
          setBulkDeleteOpen(false);
          setBulkDeleteComplete(true);
        }}
        onCancel={() => setBulkDeleteOpen(false)}
      />

      <AlertDialog
        isOpen={bulkDeleteComplete}
        title="Chats Deleted"
        message="Selected chats have been removed."
        onDismiss={() => setBulkDeleteComplete(false)}
      />

      {/* Keyboard shortcuts hint */}
      <KeyboardShortcutsHint />
    </div>
  );
};
