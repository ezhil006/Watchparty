import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import AmbientParticleSphere from "@/components/AmbientParticleSphere";
import BottomNavDock, { type DashboardTab } from "@/components/BottomNavDock";
import LoginPage from "@/components/LoginPage";
import TopHeader from "@/components/TopHeader";
import { DancingSpinner } from "@/components/ui/DancingSpinner";
import ChatsTab from "@/components/dashboard/ChatsTab";
import FullscreenTheatreOverlay from "@/components/dashboard/FullscreenTheatreOverlay";
import ProfileTab, { type BeforeInstallPromptEvent } from "@/components/dashboard/ProfileTab";
import TheatreTab, {
  loadRecentSessions,
  RECENT_SESSIONS_KEY,
  saveRecentSession,
  type RecentSessionEntry,
} from "@/components/dashboard/TheatreTab";
import { useWatchParty } from "@/hooks/useWatchParty";
import {
  downloadChatBackupJson,
  flushOutbox,
  readCachedMessagesCount,
  sendMessageWithOutbox,
  subscribeConnections,
  subscribeMessages,
  type ChatMessage,
  type ConnectionDoc,
} from "@/lib/chatStore";
import {
  appleProvider,
  auth,
  googleProvider,
  isFirebaseConfigured,
  logout,
  mapFirebaseUser,
  type AppUser,
} from "@/lib/firebase";
import { clearOutbox, getOutboxCounts } from "@/lib/outboxQueue";

const AUTH_STORAGE_KEY = "syncwatch_user";
const PENDING_INVITE_KEY = "watchparty_pending_invite";

function readStoredUser(): AppUser | null {
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.email === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function readInitialInviteToken(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = (params.get("invite") || "").trim();
    if (fromUrl) {
      window.sessionStorage.setItem(PENDING_INVITE_KEY, fromUrl);
      return fromUrl;
    }
    const stored = (window.sessionStorage.getItem(PENDING_INVITE_KEY) || "").trim();
    return stored || null;
  } catch {
    return null;
  }
}

interface WatchPartyDashboardProps {
  user: AppUser;
  deferredInstallPrompt: BeforeInstallPromptEvent | null;
  pendingInviteToken: string | null;
  onConsumeInviteToken: () => void;
  onDisplayNameUpdated: (name: string) => void;
  onInstallPromptConsumed: () => void;
  onSignOut: () => Promise<void>;
}

function WatchPartyDashboard({
  user,
  deferredInstallPrompt,
  pendingInviteToken,
  onConsumeInviteToken,
  onDisplayNameUpdated,
  onInstallPromptConsumed,
  onSignOut,
}: WatchPartyDashboardProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const wp = useWatchParty(videoRef);

  const [activeTab, setActiveTab] = useState<DashboardTab>("chats");
  const [recentSessions, setRecentSessions] = useState<RecentSessionEntry[]>(() =>
    loadRecentSessions()
  );
  const [initialRoomCode, setInitialRoomCode] = useState("");
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  const [connections, setConnections] = useState<ConnectionDoc[]>([]);
  const [optimisticConnection, setOptimisticConnection] = useState<ConnectionDoc | null>(null);
  const [selectedPeerUid, setSelectedPeerUid] = useState<string | null>(null);
  const [activeMessages, setActiveMessages] = useState<ChatMessage[]>([]);

  const [cachedMessagesCount, setCachedMessagesCount] = useState(0);
  const [outboxCounts, setOutboxCounts] = useState<{ pending: number; failed: number }>({
    pending: 0,
    failed: 0,
  });

  const [isLaunchingTheatre, setIsLaunchingTheatre] = useState(false);
  const [theatrePeerUid, setTheatrePeerUid] = useState<string | null>(null);
  const pendingTheatrePeerRef = useRef<ConnectionDoc | null>(null);

  // Check ?room= deep link into standalone Theatre tab.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get("room") || "").trim().toUpperCase();
    if (code.length === 6) {
      setInitialRoomCode(code);
      setActiveTab("theatre");
    }
  }, []);

  // Ensure Chats tab opens when an invite link awaits resolution.
  useEffect(() => {
    if (pendingInviteToken) {
      setActiveTab("chats");
    }
  }, [pendingInviteToken]);

  // Network connectivity listener + automatic outbox flush.
  useEffect(() => {
    void flushOutbox(user.uid);
    const onOnline = () => {
      setIsOnline(true);
      void flushOutbox(user.uid);
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [user.uid]);

  // Subscribe to remembered 1-on-1 connections in Firestore (backed by IndexedDB cache).
  useEffect(() => {
    const unsubscribe = subscribeConnections(user.uid, list => {
      setConnections(list);
    });
    return () => unsubscribe();
  }, [user.uid]);

  const effectiveConnections = useMemo(() => {
    if (
      optimisticConnection &&
      !connections.some(c => c.peerUid === optimisticConnection.peerUid)
    ) {
      return [optimisticConnection, ...connections];
    }
    return connections;
  }, [connections, optimisticConnection]);

  const activeChatConnection = useMemo(() => {
    const targetPeer = wp.session ? theatrePeerUid : selectedPeerUid;
    if (!targetPeer) return null;
    return effectiveConnections.find(c => c.peerUid === targetPeer) || null;
  }, [effectiveConnections, selectedPeerUid, theatrePeerUid, wp.session]);

  // Subscribe to active DM message stream (when viewing a thread or inside Theatre with a friend).
  useEffect(() => {
    if (!activeChatConnection) {
      setActiveMessages([]);
      return;
    }
    const unsubscribe = subscribeMessages(activeChatConnection.chatId, msgs => {
      setActiveMessages(msgs);
    });
    return () => unsubscribe();
  }, [activeChatConnection?.chatId]);

  // Track IndexedDB storage & outbox counts for ProfileTab.
  const refreshStorageStats = useCallback(async () => {
    const [counts, msgCount] = await Promise.all([
      getOutboxCounts(user.uid),
      readCachedMessagesCount(user.uid, effectiveConnections),
    ]);
    setOutboxCounts(counts);
    setCachedMessagesCount(msgCount);
  }, [user.uid, effectiveConnections]);

  useEffect(() => {
    void refreshStorageStats();
    const handler = () => {
      void refreshStorageStats();
    };
    window.addEventListener("watchparty-outbox-changed", handler);
    return () => window.removeEventListener("watchparty-outbox-changed", handler);
  }, [refreshStorageStats, activeMessages.length, activeTab]);

  // Record recent Theatre rooms and dispatch DM theatre_invite when launched from a chat.
  useEffect(() => {
    if (!wp.session) return;
    setRecentSessions(saveRecentSession(wp.session.code, wp.session.role));
    setIsLaunchingTheatre(false);

    const peer = pendingTheatrePeerRef.current;
    if (peer && wp.session.role === "host") {
      pendingTheatrePeerRef.current = null;
      void sendMessageWithOutbox({
        user,
        peerUid: peer.peerUid,
        chatId: peer.chatId,
        type: "theatre_invite",
        text: "Started a synchronized Theatre room — tap Join Theatre to watch together.",
        theatreCode: wp.session.code,
      });
    }
  }, [wp.session?.code, wp.session?.role, user]);

  useEffect(() => {
    if (wp.statusMessage.isError) {
      setIsLaunchingTheatre(false);
      pendingTheatrePeerRef.current = null;
    }
  }, [wp.statusMessage]);

  const handleSelectPeer = useCallback(
    (peerUid: string | null, optimisticConn?: ConnectionDoc) => {
      if (optimisticConn) {
        setOptimisticConnection(optimisticConn);
      }
      setSelectedPeerUid(peerUid);
    },
    []
  );

  const handleLaunchTheatreFromChat = useCallback(
    (conn: ConnectionDoc) => {
      pendingTheatrePeerRef.current = conn;
      setTheatrePeerUid(conn.peerUid);
      setIsLaunchingTheatre(true);
      wp.createRoom();
    },
    [wp]
  );

  const handleJoinTheatreCode = useCallback(
    (code: string) => {
      if (selectedPeerUid) {
        setTheatrePeerUid(selectedPeerUid);
      }
      wp.joinRoom(code);
    },
    [selectedPeerUid, wp]
  );

  const handleCreateStandaloneTheatre = useCallback(() => {
    pendingTheatrePeerRef.current = null;
    setTheatrePeerUid(null);
    wp.createRoom();
  }, [wp]);

  const handleJoinStandaloneTheatre = useCallback(
    (code: string) => {
      pendingTheatrePeerRef.current = null;
      setTheatrePeerUid(null);
      return wp.joinRoom(code);
    },
    [wp]
  );

  const handleLeaveTheatre = useCallback(() => {
    const returnToPeer = theatrePeerUid;
    pendingTheatrePeerRef.current = null;
    setIsLaunchingTheatre(false);
    wp.leaveRoom();
    if (returnToPeer) {
      setSelectedPeerUid(returnToPeer);
      setActiveTab("chats");
    }
    setTheatrePeerUid(null);
  }, [theatrePeerUid, wp]);

  const totalUnreadCount = useMemo(
    () => effectiveConnections.reduce((acc, c) => acc + (c.unreadCount || 0), 0),
    [effectiveConnections]
  );

  return (
    <div className="relative min-h-dvh">
      {!wp.session && <AmbientParticleSphere />}

      {!wp.session ? (
        <>
          <TopHeader
            user={user}
            wsConnected={wp.wsConnected}
            clockSynced={wp.clockSynced}
            rttMs={wp.rttMs}
            onProfileClick={() => setActiveTab("profile")}
          />

          <main className="relative z-10 px-4 pt-5 pb-28 md:px-8 md:pt-8">
            {activeTab === "chats" && (
              <ChatsTab
                user={user}
                connections={effectiveConnections}
                selectedPeerUid={selectedPeerUid}
                activeMessages={activeMessages}
                isOnline={isOnline}
                isLaunchingTheatre={isLaunchingTheatre}
                activeRoomCode={wp.session?.code || null}
                pendingInviteToken={pendingInviteToken}
                onSelectPeer={handleSelectPeer}
                onConsumeInviteToken={onConsumeInviteToken}
                onLaunchTheatre={handleLaunchTheatreFromChat}
                onJoinTheatreCode={handleJoinTheatreCode}
              />
            )}

            {activeTab === "theatre" && (
              <TheatreTab
                initialJoinCode={initialRoomCode}
                wsConnected={wp.wsConnected}
                clockSynced={wp.clockSynced}
                isRoomPending={wp.isRoomPending}
                errorMessage={wp.statusMessage.isError ? wp.statusMessage.text : undefined}
                rttMs={wp.rttMs}
                offsetMs={wp.offsetMs}
                session={wp.session}
                roomState={wp.roomState}
                verifyStatus={wp.verifyStatus}
                recentSessions={recentSessions}
                onClearError={() => {
                  /* error clears naturally on next action */
                }}
                onCreateRoom={handleCreateStandaloneTheatre}
                onJoinRoom={handleJoinStandaloneTheatre}
              />
            )}

            {activeTab === "profile" && (
              <ProfileTab
                user={user}
                deferredInstallPrompt={deferredInstallPrompt}
                cachedMessagesCount={cachedMessagesCount}
                outboxCounts={outboxCounts}
                isOnline={isOnline}
                onDownloadBackup={() => downloadChatBackupJson(user.uid, effectiveConnections)}
                onDisplayNameUpdated={onDisplayNameUpdated}
                onInstallPromptConsumed={onInstallPromptConsumed}
                onSignOut={onSignOut}
              />
            )}
          </main>

          <BottomNavDock
            activeTab={activeTab}
            unreadCount={totalUnreadCount}
            onSelectTab={setActiveTab}
          />
        </>
      ) : (
        <FullscreenTheatreOverlay
          user={user}
          videoRef={videoRef}
          wp={wp}
          activeConnection={activeChatConnection}
          activeMessages={activeMessages}
          isOnline={isOnline}
          onLeaveTheatre={handleLeaveTheatre}
          onJoinTheatreCode={handleJoinTheatreCode}
        />
      )}
    </div>
  );
}

export default function App() {
  const firebaseReady = isFirebaseConfigured();
  const [user, setUser] = useState<AppUser | null>(() => (firebaseReady ? null : readStoredUser()));
  const [authLoading, setAuthLoading] = useState(firebaseReady);
  const [authNotice, setAuthNotice] = useState("");
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(
    null
  );
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() =>
    readInitialInviteToken()
  );

  useEffect(() => {
    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
  }, []);

  useEffect(() => {
    if (!firebaseReady) return;
    const unsubscribe = onAuthStateChanged(auth, fbUser => {
      setUser(fbUser ? mapFirebaseUser(fbUser) : null);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, [firebaseReady]);

  const handleConsumeInviteToken = useCallback(() => {
    setPendingInviteToken(null);
    try {
      window.sessionStorage.removeItem(PENDING_INVITE_KEY);
      const url = new URL(window.location.href);
      if (url.searchParams.has("invite")) {
        url.searchParams.delete("invite");
        window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      }
    } catch {
      // ignore history errors
    }
  }, []);

  const handleEmailAuth = async (mode: "signin" | "signup", email: string, password: string) => {
    const trimmed = email.trim();
    if (!trimmed || !password) {
      setAuthNotice("Please enter both email and password.");
      return;
    }

    if (!firebaseReady) {
      const nextUser: AppUser = {
        uid: "local-user",
        email: trimmed,
        displayName: trimmed.split("@")[0] || "Viewer",
        photoURL: null,
        provider: "Email",
      };
      try {
        window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextUser));
      } catch {
        // ignore storage restrictions
      }
      setAuthNotice("");
      setUser(nextUser);
      return;
    }

    try {
      setAuthNotice("");
      if (mode === "signup") {
        await createUserWithEmailAndPassword(auth, trimmed, password);
      } else {
        await signInWithEmailAndPassword(auth, trimmed, password);
      }
    } catch (err: any) {
      const code = err?.code || "";
      if (
        code === "auth/invalid-credential" ||
        code === "auth/wrong-password" ||
        code === "auth/user-not-found"
      ) {
        setAuthNotice("Invalid email or password.");
      } else if (code === "auth/operation-not-allowed") {
        setAuthNotice(
          "Email/Password sign-in is disabled in Firebase Console (Authentication → Sign-in method)."
        );
      } else if (code === "auth/email-already-in-use") {
        setAuthNotice("An account with this email already exists. Try signing in.");
      } else if (code === "auth/weak-password") {
        setAuthNotice("Password must be at least 6 characters.");
      } else if (code === "auth/too-many-requests") {
        setAuthNotice("Too many attempts. Please wait and try again.");
      } else {
        setAuthNotice(err?.message || "Failed to authenticate with Firebase.");
      }
    }
  };

  const handleFederatedSignIn = async (providerName: "Google" | "Apple") => {
    if (!firebaseReady) {
      setAuthNotice(
        `Add VITE_FIREBASE_API_KEY and VITE_FIREBASE_APP_ID in .env to enable ${providerName} Sign-In.`
      );
      return;
    }
    try {
      setAuthNotice("");
      const provider = providerName === "Google" ? googleProvider : appleProvider;
      await signInWithPopup(auth, provider);
    } catch (err: any) {
      setAuthNotice(err?.message || `${providerName} sign-in failed.`);
    }
  };

  const handleSignOut = async () => {
    await clearOutbox();
    try {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
      window.localStorage.removeItem(RECENT_SESSIONS_KEY);
    } catch {
      // ignore
    }
    if (firebaseReady) {
      await logout().catch(() => {});
    }
    setUser(null);
  };

  const handleDisplayNameUpdated = (displayName: string) => {
    setUser(prev => {
      if (!prev) return prev;
      const updated = { ...prev, displayName };
      if (!firebaseReady) {
        try {
          window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(updated));
        } catch {
          // ignore
        }
      }
      return updated;
    });
  };

  if (authLoading) {
    return (
      <main className="relative isolate flex min-h-screen items-center justify-center bg-obsidian-base p-4">
        <AmbientParticleSphere />
        <DancingSpinner size="lg" label="Checking session..." className="relative z-10" />
      </main>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onEmailSignIn={(email, password) => handleEmailAuth("signin", email, password)}
        onEmailSignUp={(email, password) => handleEmailAuth("signup", email, password)}
        onGoogleSignIn={() => handleFederatedSignIn("Google")}
        onAppleSignIn={() => handleFederatedSignIn("Apple")}
        notice={authNotice}
      />
    );
  }

  return (
    <WatchPartyDashboard
      user={user}
      deferredInstallPrompt={deferredInstallPrompt}
      pendingInviteToken={pendingInviteToken}
      onConsumeInviteToken={handleConsumeInviteToken}
      onDisplayNameUpdated={handleDisplayNameUpdated}
      onInstallPromptConsumed={() => setDeferredInstallPrompt(null)}
      onSignOut={handleSignOut}
    />
  );
}
