import { useEffect, useRef, useState } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { ArrowLeft, Check, Copy, Maximize2, Pause, Play, RotateCcw, RotateCw, Upload } from "lucide-react";
import AmbientParticleSphere from "@/components/AmbientParticleSphere";
import BottomNavDock, { type DashboardTab } from "@/components/BottomNavDock";
import LoginPage from "@/components/LoginPage";
import TopHeader from "@/components/TopHeader";
import ConnectionsTab, {
  loadRecentSessions,
  saveRecentSession,
  type RecentSessionEntry,
} from "@/components/dashboard/ConnectionsTab";
import HomeTab from "@/components/dashboard/HomeTab";
import ProfileTab, { type BeforeInstallPromptEvent } from "@/components/dashboard/ProfileTab";
import { formatTime, useWatchParty } from "@/hooks/useWatchParty";
import {
  appleProvider,
  auth,
  googleProvider,
  isFirebaseConfigured,
  logout,
  mapFirebaseUser,
  type AppUser,
} from "@/lib/firebase";

const AUTH_STORAGE_KEY = "syncwatch_user";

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

interface WatchPartyDashboardProps {
  user: AppUser;
  deferredInstallPrompt: BeforeInstallPromptEvent | null;
  onDisplayNameUpdated: (name: string) => void;
  onInstallPromptConsumed: () => void;
  onSignOut: () => Promise<void>;
}

function WatchPartyDashboard({
  user,
  deferredInstallPrompt,
  onDisplayNameUpdated,
  onInstallPromptConsumed,
  onSignOut,
}: WatchPartyDashboardProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>("home");
  const [recentSessions, setRecentSessions] = useState<RecentSessionEntry[]>(() =>
    loadRecentSessions()
  );
  const [initialRoomCode, setInitialRoomCode] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);

  const wp = useWatchParty(videoRef);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get("room") || "").trim().toUpperCase();
    if (code.length === 6) {
      setInitialRoomCode(code);
    }
  }, []);

  useEffect(() => {
    if (wp.session) {
      setRecentSessions(saveRecentSession(wp.session.code, wp.session.role));
    }
  }, [wp.session?.code, wp.session?.role]);

  const firstName = user.displayName.trim().split(/\s+/)[0] || "Viewer";

  const handleCopyCode = async () => {
    if (!wp.session) return;
    try {
      await navigator.clipboard.writeText(wp.session.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleFullscreen = () => {
    const v = videoRef.current as any;
    if (!v) return;
    if (v.requestFullscreen) v.requestFullscreen().catch(() => {});
    else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
  };

  const handleRejoinRoom = (code: string) => {
    setActiveTab("home");
    wp.joinRoom(code);
  };

  const bannerStyles: Record<string, string> = {
    idle: "border-white/[0.12] bg-deep-slate/70 text-label-slate",
    hashing: "border-white/[0.12] bg-deep-slate/70 text-label-slate",
    waiting: "border-warning/45 bg-warning/10 text-warning",
    mismatch: "border-dark-error/55 bg-dark-error/10 text-dark-error",
    verified: "border-success/50 bg-success/10 text-success",
  };

  return (
    <div className="relative min-h-dvh">
      {!wp.session && <AmbientParticleSphere />}

      <TopHeader
        user={user}
        wsConnected={wp.wsConnected}
        clockSynced={wp.clockSynced}
        rttMs={wp.rttMs}
        inRoom={Boolean(wp.session)}
        onProfileClick={() => setActiveTab("profile")}
      />

      {!wp.session ? (
        <>
          <main className="relative z-10 px-5 pt-6 pb-28 md:px-8 md:pt-10">
            {activeTab === "home" && (
              <HomeTab
                firstName={firstName}
                wsConnected={wp.wsConnected}
                initialJoinCode={initialRoomCode}
                errorMessage={wp.statusMessage.isError ? wp.statusMessage.text : undefined}
                onCreateRoom={wp.createRoom}
                onJoinRoom={wp.joinRoom}
              />
            )}

            {activeTab === "connections" && (
              <ConnectionsTab
                wsConnected={wp.wsConnected}
                clockSynced={wp.clockSynced}
                rttMs={wp.rttMs}
                offsetMs={wp.offsetMs}
                session={wp.session}
                roomState={wp.roomState}
                verifyStatus={wp.verifyStatus}
                recentSessions={recentSessions}
                onRejoinRoom={handleRejoinRoom}
              />
            )}

            {activeTab === "profile" && (
              <ProfileTab
                user={user}
                deferredInstallPrompt={deferredInstallPrompt}
                onDisplayNameUpdated={onDisplayNameUpdated}
                onInstallPromptConsumed={onInstallPromptConsumed}
                onSignOut={onSignOut}
              />
            )}
          </main>

          <BottomNavDock activeTab={activeTab} onSelectTab={setActiveTab} />
        </>
      ) : (
        <main id="room" className="relative z-10 mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-5 md:px-8 md:py-7">
          {/* Active Room Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              id="leaveBtn"
              type="button"
              onClick={wp.leaveRoom}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.06] px-4 py-1.5 text-xs font-medium text-heading-ink backdrop-blur-xl transition hover:border-white/25 hover:bg-white/[0.12]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Dashboard</span>
            </button>

            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-deep-slate/80 px-3 py-1.5 text-xs text-label-slate">
                <span>Room</span>
                <b
                  id="roomCode"
                  className="font-mono text-sm font-semibold tracking-[0.16em] text-cyan-glow"
                >
                  {wp.session.code}
                </b>
              </span>
              <span id="peopleBadge" className="text-xs text-label-slate">
                {wp.roomState?.reconnectingRole
                  ? `${wp.roomState.connectedCount} / ${wp.roomState.maxDevices} connected · Friend reconnecting`
                  : `${wp.roomState?.connectedCount ?? 1} / ${wp.roomState?.maxDevices ?? 2} connected`}
              </span>
              <button
                id="copyBtn"
                type="button"
                onClick={handleCopyCode}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.05] px-3 py-1 text-xs font-medium text-heading-ink transition hover:bg-white/[0.1]"
              >
                {copiedCode ? (
                  <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedCode ? "Copied!" : "Copy code"}</span>
              </button>
            </div>
          </div>

          {/* Local File Picker & SHA-256 Verification Card */}
          <section className="rounded-xl border border-white/[0.12] bg-white/[0.04] p-4 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label
                htmlFor="fileInput"
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.08] px-4 py-2 text-sm font-medium text-heading-ink transition hover:border-indigo-glow/50 hover:bg-white/[0.14]"
              >
                <Upload className="h-4 w-4 text-cyan-glow" aria-hidden="true" />
                <span>Choose video file</span>
              </label>
              <input
                id="fileInput"
                type="file"
                accept="video/*,video/mp4,video/webm"
                onChange={e => wp.selectFile(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
              <span id="fileName" className="min-w-[160px] flex-1 truncate text-sm text-label-slate">
                {wp.fileName}
              </span>
            </div>

            {wp.showProgress && (
              <div id="hashProgressWrap" className="mt-3.5">
                <div className="mb-1.5 flex justify-between text-xs tabular-nums text-label-slate">
                  <span id="hashLabel">{wp.hashLabel}</span>
                  <span id="hashPercent" className="font-mono">
                    {wp.hashPercent}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full border border-white/[0.1] bg-obsidian-base">
                  <div
                    id="hashBar"
                    style={{ width: `${wp.hashPercent}%` }}
                    className="h-full bg-gradient-to-r from-indigo-glow to-cyan-glow transition-[width] duration-150"
                  />
                </div>
              </div>
            )}

            <div
              id="verifyBanner"
              role="status"
              aria-live="polite"
              className={`mt-3.5 rounded-xl border px-3.5 py-2.5 text-sm font-medium ${bannerStyles[wp.verifyStatus]}`}
            >
              {wp.verifyText}
            </div>
          </section>

          {/* Synchronized Player Card */}
          <section className="rounded-xl border border-white/[0.12] bg-white/[0.04] p-3.5 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl md:p-4">
            <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
              <video
                ref={videoRef}
                id="video"
                playsInline
                preload="auto"
                onLoadedMetadata={wp.onVideoLoadedMetadata}
                onError={wp.onVideoError}
                className="block h-full w-full bg-black object-contain"
              />
              {wp.showTapOverlay && (
                <div
                  id="tapPlayOverlay"
                  className="absolute inset-0 flex items-center justify-center bg-obsidian-base/80 backdrop-blur-sm"
                >
                  <button
                    id="tapPlayBtn"
                    type="button"
                    onClick={wp.unlockTapPlay}
                    className="min-h-[44px] cursor-pointer rounded-xl bg-light-primary px-5 py-2.5 text-sm font-medium text-heading-ink shadow-lg hover:bg-indigo-glow"
                  >
                    Tap to unlock playback
                  </button>
                </div>
              )}
            </div>

            <div className="mt-3">
              <input
                id="seek"
                type="range"
                min={0}
                max={wp.duration || 0}
                step={0.1}
                value={wp.currentTime}
                disabled={!wp.controlsUnlocked}
                aria-label="Seek position"
                onInput={e => wp.setDraggingSeek(true, Number((e.target as HTMLInputElement).value))}
                onChange={e => wp.seekTo(Number(e.target.value))}
                className="h-7 w-full cursor-pointer accent-indigo-glow disabled:cursor-not-allowed disabled:opacity-40"
              />
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <button
                  id="backBtn"
                  type="button"
                  disabled={!wp.controlsUnlocked}
                  onClick={() => wp.seekBy(-10)}
                  className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-deep-slate/80 px-4 py-2 text-sm font-medium text-heading-ink transition hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>-10s</span>
                </button>
                <button
                  id="playBtn"
                  type="button"
                  disabled={!wp.controlsUnlocked}
                  onClick={wp.togglePlay}
                  className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-light-primary px-5 py-2 text-sm font-medium text-heading-ink transition hover:bg-indigo-glow disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
                >
                  {wp.isPlaying ? (
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  )}
                  <span>{wp.isPlaying ? "Pause" : "Play"}</span>
                </button>
                <button
                  id="fwdBtn"
                  type="button"
                  disabled={!wp.controlsUnlocked}
                  onClick={() => wp.seekBy(10)}
                  className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-deep-slate/80 px-4 py-2 text-sm font-medium text-heading-ink transition hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
                >
                  <RotateCw className="h-4 w-4" aria-hidden="true" />
                  <span>+10s</span>
                </button>
                <button
                  id="fullBtn"
                  type="button"
                  onClick={handleFullscreen}
                  className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-deep-slate/80 px-4 py-2 text-sm font-medium text-heading-ink transition hover:bg-white/[0.1] sm:flex-none"
                >
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                  <span>Full screen</span>
                </button>
              </div>
              <span id="timeDisplay" className="font-mono text-xs tabular-nums text-label-slate sm:text-sm">
                {formatTime(wp.currentTime)} / {formatTime(wp.duration)}
              </span>
            </div>
          </section>

          <p
            id="roomStatus"
            role="status"
            aria-live="polite"
            className={`min-h-[1.3em] text-sm ${wp.statusMessage.isError ? "text-dark-error" : "text-label-slate"}`}
          >
            {wp.statusMessage.text}
          </p>
        </main>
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
    if (firebaseReady) {
      await logout().catch(() => {});
    }
    try {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // ignore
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
      <main className="flex min-h-screen items-center justify-center bg-obsidian-base text-sm text-label-slate">
        Checking session...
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
      onDisplayNameUpdated={handleDisplayNameUpdated}
      onInstallPromptConsumed={() => setDeferredInstallPrompt(null)}
      onSignOut={handleSignOut}
    />
  );
}
