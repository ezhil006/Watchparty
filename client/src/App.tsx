import { useEffect, useMemo, useRef, useState } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import LoginPage from "@/components/LoginPage";
import ParticleSphere from "@/components/ParticleSphere";
import { formatTime, useWatchParty } from "@/hooks/useWatchParty";
import {
  appleProvider,
  auth,
  googleProvider,
  isFirebaseConfigured,
} from "@/lib/firebase";

const AUTH_STORAGE_KEY = "syncwatch_user";

interface AuthUser {
  email: string;
  provider: "email" | "firebase";
}

function readStoredUser(): AuthUser | null {
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.email === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function WatchPartyShell({ user, onSignOut }: { user: AuthUser; onSignOut: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const codeInputRef = useRef<HTMLInputElement | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [copied, setCopied] = useState(false);

  const wp = useWatchParty(videoRef);
  const sphereParams = useMemo(
    () => ({
      color: [34, 211, 238] as [number, number, number],
      background: "#0b0d12",
      perspective: 250,
    }),
    []
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialRoom = (params.get("room") || "").trim().toUpperCase();
    if (initialRoom.length === 6) {
      setCodeInput(initialRoom);
    }
  }, []);

  const dotColor = !wp.wsConnected
    ? "bg-red-500"
    : !wp.clockSynced || wp.rttMs > 400
      ? "bg-amber-500"
      : "bg-green-500";

  const syncText = !wp.wsConnected
    ? wp.session
      ? "Reconnecting..."
      : "Disconnected"
    : !wp.clockSynced
      ? "Syncing clock..."
      : `RTT: ${wp.rttMs} ms · Offset: ${wp.offsetMs >= 0 ? "+" : ""}${wp.offsetMs} ms`;

  const bannerStyles: Record<string, string> = {
    idle: "border-[#252c3f] bg-[#0b0d12] text-[#939db4]",
    hashing: "border-[#252c3f] bg-[#0b0d12] text-[#939db4]",
    waiting: "border-amber-500/45 bg-amber-500/10 text-amber-300",
    mismatch: "border-red-500/55 bg-red-500/10 text-red-300",
    verified: "border-green-500/50 bg-green-500/10 text-green-300",
  };

  const handleJoin = () => {
    const ok = wp.joinRoom(codeInput);
    if (!ok) codeInputRef.current?.focus();
  };

  const handleCopy = async () => {
    if (!wp.session) return;
    try {
      await navigator.clipboard.writeText(wp.session.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleFullscreen = () => {
    const v = videoRef.current as any;
    if (!v) return;
    if (v.requestFullscreen) v.requestFullscreen().catch(() => {});
    else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
  };

  return (
    <>
      {!wp.session && (
        <ParticleSphere
          id="lobby-particle-sphere"
          params={sphereParams}
          className="pointer-events-none fixed inset-0 z-0 h-full w-full"
        />
      )}
      <main className="relative z-10 mx-auto flex min-h-dvh max-w-[720px] flex-col gap-3.5 p-3.5 sm:p-4">
      <header className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="" className="h-7 w-7 rounded-[7px]" />
          <h1 className="text-[1.1rem] font-semibold tracking-tight text-[#eef1f7]">SyncWatch</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            id="syncPill"
            title="WebSocket round-trip latency and shared clock offset"
            className="inline-flex items-center gap-2 rounded-full border border-[#252c3f] bg-[#131722]/85 px-3 py-1.5 text-xs tabular-nums text-[#939db4] backdrop-blur-md"
          >
            <span id="connDot" className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
            <span id="syncStats">{syncText}</span>
          </div>
          <button
            id="signOutBtn"
            type="button"
            onClick={() => {
              if (wp.session) wp.leaveRoom();
              onSignOut();
            }}
            title={`Signed in as ${user.email}`}
            className="min-h-[32px] cursor-pointer rounded-full border border-[#252c3f] bg-[#131722]/85 px-3 py-1 text-xs font-medium text-[#939db4] backdrop-blur-md transition hover:border-[#3a4663] hover:text-[#eef1f7]"
          >
            Sign out
          </button>
        </div>
      </header>

      {!wp.session ? (
        <section
          id="lobby"
          className="my-auto flex flex-col gap-3 rounded-xl border border-[#252c3f] bg-[#131722]/75 p-4 backdrop-blur-md sm:p-5"
        >
          <p className="text-sm text-[#939db4]">
            Play your own local video copy in sync. Zero video bytes ever leave your device.
          </p>

          <button
            id="createBtn"
            type="button"
            onClick={wp.createRoom}
            className="min-h-[44px] cursor-pointer rounded-[10px] border border-[#6366f1] bg-[#6366f1] px-4 py-2.5 font-medium text-white transition hover:bg-[#5254e8] active:translate-y-px"
          >
            Create room (host)
          </button>

          <div className="flex items-center gap-2.5 text-xs uppercase tracking-wider text-[#939db4] before:h-px before:flex-1 before:bg-[#252c3f] after:h-px after:flex-1 after:bg-[#252c3f]">
            or join with code
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={codeInputRef}
              id="codeIn"
              type="text"
              maxLength={6}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="6-char code"
              aria-label="Room code"
              value={codeInput}
              onChange={e => setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
              onKeyDown={e => {
                if (e.key === "Enter") handleJoin();
              }}
              className="min-h-[44px] min-w-[140px] flex-1 rounded-[10px] border border-[#252c3f] bg-[#0b0d12] px-3.5 py-2.5 text-center text-[1.05rem] font-semibold uppercase tracking-[0.18em] text-[#eef1f7] placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-[#939db4]"
            />
            <button
              id="joinBtn"
              type="button"
              onClick={handleJoin}
              className="min-h-[44px] cursor-pointer rounded-[10px] border border-[#252c3f] bg-[#1a2030] px-4 py-2.5 font-medium text-[#eef1f7] transition hover:border-[#3a4663] hover:bg-[#222a3f] active:translate-y-px"
            >
              Join room
            </button>
          </div>

          <p
            id="lobbyStatus"
            role="status"
            aria-live="polite"
            className={`min-h-[1.3em] text-sm ${wp.statusMessage.isError ? "text-red-300" : "text-[#939db4]"}`}
          >
            {wp.statusMessage.text}
          </p>
        </section>
      ) : (
        <section id="room" className="flex flex-col gap-3.5">
          <div className="rounded-xl border border-[#252c3f] bg-[#131722] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#252c3f] bg-[#0b0d12] px-3 py-1.5 text-sm">
                  Room <b id="roomCode" className="text-base tracking-[0.14em] text-[#22d3ee]">{wp.session.code}</b>
                </span>
                <span id="peopleBadge" className="text-sm text-[#939db4]">
                  {wp.roomState?.reconnectingRole
                    ? `${wp.roomState.connectedCount} / ${wp.roomState.maxDevices} connected · Friend reconnecting`
                    : `${wp.roomState?.connectedCount ?? 1} / ${wp.roomState?.maxDevices ?? 2} connected`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  id="copyBtn"
                  type="button"
                  onClick={handleCopy}
                  className="min-h-[36px] cursor-pointer rounded-[10px] border border-[#252c3f] bg-transparent px-3 py-1.5 text-sm font-medium text-[#eef1f7] transition hover:border-[#3a4663] hover:bg-[#222a3f]"
                >
                  {copied ? "Copied!" : "Copy code"}
                </button>
                <button
                  id="leaveBtn"
                  type="button"
                  onClick={wp.leaveRoom}
                  className="min-h-[36px] cursor-pointer rounded-[10px] border border-[#252c3f] bg-transparent px-3 py-1.5 text-sm font-medium text-[#eef1f7] transition hover:border-[#3a4663] hover:bg-[#222a3f]"
                >
                  Leave
                </button>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#252c3f] pt-3">
              <label
                htmlFor="fileInput"
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[10px] border border-[#252c3f] bg-[#1a2030] px-4 py-2.5 text-sm font-medium text-[#eef1f7] transition hover:border-[#3a4663] hover:bg-[#222a3f]"
              >
                Choose video file
              </label>
              <input
                id="fileInput"
                type="file"
                accept="video/*,video/mp4,video/webm"
                onChange={e => wp.selectFile(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
              <span id="fileName" className="min-w-[160px] flex-1 truncate text-sm text-[#939db4]">
                {wp.fileName}
              </span>
            </div>

            {wp.showProgress && (
              <div id="hashProgressWrap" className="mt-3">
                <div className="mb-1.5 flex justify-between text-xs tabular-nums text-[#939db4]">
                  <span id="hashLabel">{wp.hashLabel}</span>
                  <span id="hashPercent">{wp.hashPercent}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full border border-[#252c3f] bg-[#0b0d12]">
                  <div
                    id="hashBar"
                    style={{ width: `${wp.hashPercent}%` }}
                    className="h-full bg-gradient-to-r from-[#6366f1] to-[#22d3ee] transition-[width] duration-150"
                  />
                </div>
              </div>
            )}

            <div
              id="verifyBanner"
              role="status"
              aria-live="polite"
              className={`mt-3 rounded-[10px] border px-3 py-2.5 text-sm font-medium ${bannerStyles[wp.verifyStatus]}`}
            >
              {wp.verifyText}
            </div>
          </div>

          <div className="rounded-xl border border-[#252c3f] bg-[#131722] p-3">
            <div className="relative aspect-video w-full overflow-hidden rounded-[10px] bg-black">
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
                  className="absolute inset-0 flex items-center justify-center bg-[#0b0d12]/75"
                >
                  <button
                    id="tapPlayBtn"
                    type="button"
                    onClick={wp.unlockTapPlay}
                    className="min-h-[44px] cursor-pointer rounded-[10px] border border-[#6366f1] bg-[#6366f1] px-4 py-2.5 font-medium text-white hover:bg-[#5254e8]"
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
                className="h-7 w-full cursor-pointer accent-[#6366f1] disabled:cursor-not-allowed disabled:opacity-40"
              />
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <button
                  id="backBtn"
                  type="button"
                  disabled={!wp.controlsUnlocked}
                  onClick={() => wp.seekBy(-10)}
                  className="min-h-[44px] flex-1 cursor-pointer rounded-[10px] border border-[#252c3f] bg-[#1a2030] px-4 py-2.5 font-medium text-[#eef1f7] transition hover:border-[#3a4663] hover:bg-[#222a3f] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
                >
                  -10s
                </button>
                <button
                  id="playBtn"
                  type="button"
                  disabled={!wp.controlsUnlocked}
                  onClick={wp.togglePlay}
                  className="min-h-[44px] flex-1 cursor-pointer rounded-[10px] border border-[#6366f1] bg-[#6366f1] px-4 py-2.5 font-medium text-white transition hover:bg-[#5254e8] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
                >
                  {wp.isPlaying ? "Pause" : "Play"}
                </button>
                <button
                  id="fwdBtn"
                  type="button"
                  disabled={!wp.controlsUnlocked}
                  onClick={() => wp.seekBy(10)}
                  className="min-h-[44px] flex-1 cursor-pointer rounded-[10px] border border-[#252c3f] bg-[#1a2030] px-4 py-2.5 font-medium text-[#eef1f7] transition hover:border-[#3a4663] hover:bg-[#222a3f] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
                >
                  +10s
                </button>
                <button
                  id="fullBtn"
                  type="button"
                  onClick={handleFullscreen}
                  className="min-h-[44px] flex-1 cursor-pointer rounded-[10px] border border-[#252c3f] bg-[#1a2030] px-4 py-2.5 font-medium text-[#eef1f7] transition hover:border-[#3a4663] hover:bg-[#222a3f] sm:flex-none"
                >
                  Full screen
                </button>
              </div>
              <span id="timeDisplay" className="text-sm tabular-nums text-[#939db4]">
                {formatTime(wp.currentTime)} / {formatTime(wp.duration)}
              </span>
            </div>
          </div>

          <p
            id="roomStatus"
            role="status"
            aria-live="polite"
            className={`min-h-[1.3em] text-sm ${wp.statusMessage.isError ? "text-red-300" : "text-[#939db4]"}`}
          >
            {wp.statusMessage.text}
          </p>
        </section>
      )}
    </main>
    </>
  );
}

export default function App() {
  const firebaseReady = isFirebaseConfigured();
  const [user, setUser] = useState<AuthUser | null>(() => (firebaseReady ? null : readStoredUser()));
  const [authLoading, setAuthLoading] = useState(firebaseReady);
  const [authNotice, setAuthNotice] = useState("");

  useEffect(() => {
    if (!firebaseReady) return;
    const unsubscribe = onAuthStateChanged(auth, fbUser => {
      if (fbUser) {
        setUser({
          email: fbUser.email || fbUser.displayName || "Authenticated user",
          provider: "firebase",
        });
      } else {
        setUser(null);
      }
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
      const nextUser: AuthUser = { email: trimmed, provider: "email" };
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
      if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
        setAuthNotice("Invalid email or password.");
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
        `Add VITE_FIREBASE_API_KEY and VITE_FIREBASE_APP_ID in .env (or src/lib/firebase.ts) to enable ${providerName} Sign-In.`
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
      await signOut(auth).catch(() => {});
    }
    try {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // ignore
    }
    setUser(null);
  };

  if (authLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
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

  return <WatchPartyShell user={user} onSignOut={handleSignOut} />;
}
