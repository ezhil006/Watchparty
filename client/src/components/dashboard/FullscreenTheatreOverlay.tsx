import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  Maximize2,
  MessageCircle,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Upload,
  X,
} from "lucide-react";
import ChatThreadView from "@/components/dashboard/ChatThreadView";
import { DancingSpinner } from "@/components/ui/DancingSpinner";
import type { ChatMessage, ConnectionDoc } from "@/lib/chatStore";
import type { AppUser } from "@/lib/firebase";
import type {
  RoomState,
  SessionInfo,
  VerifyStatus,
} from "@/hooks/useWatchParty";

interface WatchPartyControlsSlice {
  wsConnected: boolean;
  clockSynced: boolean;
  rttMs: number;
  session: SessionInfo | null;
  roomState: RoomState | null;
  statusMessage: { text: string; isError: boolean };
  fileName: string;
  isHashing: boolean;
  showProgress: boolean;
  hashLabel: string;
  hashPercent: number;
  verifyStatus: VerifyStatus;
  verifyText: string;
  controlsUnlocked: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  showTapOverlay: boolean;
  selectFile: (file: File | null) => void;
  onVideoLoadedMetadata: () => void;
  onVideoError: () => void;
  togglePlay: () => void;
  seekBy: (deltaSeconds: number) => void;
  seekTo: (posSec: number) => void;
  setDraggingSeek: (dragging: boolean, posSec?: number) => void;
  unlockTapPlay: () => void;
}

interface FullscreenTheatreOverlayProps {
  user: AppUser;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  wp: WatchPartyControlsSlice;
  activeConnection: ConnectionDoc | null;
  activeMessages: ChatMessage[];
  isOnline: boolean;
  onLeaveTheatre: () => void;
  onJoinTheatreCode: (code: string) => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
    : `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export default function FullscreenTheatreOverlay({
  user,
  videoRef,
  wp,
  activeConnection,
  activeMessages,
  isOnline,
  onLeaveTheatre,
  onJoinTheatreCode,
}: FullscreenTheatreOverlayProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const seenMsgIdsRef = useRef<Set<string>>(new Set());
  const initializedMsgsRef = useRef(false);

  const [hudActive, setHudActive] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [unreadWhileClosed, setUnreadWhileClosed] = useState(0);
  const [previewToast, setPreviewToast] = useState<{
    senderName: string;
    text: string;
  } | null>(null);

  const shouldPinControls =
    !wp.isPlaying || !wp.controlsUnlocked || chatDrawerOpen || !wp.wsConnected;
  const showHud = shouldPinControls || hudActive;

  const scheduleAutoHide = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (!wp.isPlaying || !wp.controlsUnlocked || chatDrawerOpen) {
      setHudActive(true);
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setHudActive(false);
    }, 3000);
  }, [wp.isPlaying, wp.controlsUnlocked, chatDrawerOpen]);

  const wakeHud = useCallback(() => {
    setHudActive(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  useEffect(() => {
    scheduleAutoHide();
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, [scheduleAutoHide]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Track incoming peer DM messages while Theatre chat drawer is closed.
  useEffect(() => {
    if (!activeConnection) {
      seenMsgIdsRef.current.clear();
      initializedMsgsRef.current = false;
      setUnreadWhileClosed(0);
      setPreviewToast(null);
      return;
    }

    if (!initializedMsgsRef.current) {
      for (const m of activeMessages) {
        seenMsgIdsRef.current.add(m.id);
      }
      initializedMsgsRef.current = true;
      return;
    }

    const newlyArrived = activeMessages.filter(m => !seenMsgIdsRef.current.has(m.id));
    if (newlyArrived.length === 0) return;

    for (const m of newlyArrived) {
      seenMsgIdsRef.current.add(m.id);
    }

    if (chatDrawerOpen) {
      setUnreadWhileClosed(0);
      return;
    }

    const peerIncoming = newlyArrived.filter(
      m => m.senderUid !== user.uid && !m.deleted
    );
    if (peerIncoming.length > 0) {
      const latest = peerIncoming[peerIncoming.length - 1];
      setUnreadWhileClosed(prev => prev + peerIncoming.length);
      setPreviewToast({
        senderName: activeConnection.displayName,
        text:
          latest.type === "theatre_invite"
            ? `Theatre Invite • ${latest.theatreCode}`
            : latest.text,
      });
      wakeHud();

      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setPreviewToast(null);
      }, 3500);
    }
  }, [activeConnection, activeMessages, chatDrawerOpen, user.uid, wakeHud]);

  useEffect(() => {
    if (chatDrawerOpen) {
      setUnreadWhileClosed(0);
      setPreviewToast(null);
    }
  }, [chatDrawerOpen]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const handleToggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      const target = stageRef.current || videoRef.current;
      if (target?.requestFullscreen) {
        await target.requestFullscreen();
      } else if (videoRef.current && (videoRef.current as any).webkitEnterFullscreen) {
        (videoRef.current as any).webkitEnterFullscreen();
      }
    } catch {
      // ignore fullscreen denial
    }
  };

  const handleCopyRoomCode = async () => {
    if (!wp.session?.code) return;
    try {
      await navigator.clipboard.writeText(wp.session.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const bannerStyles: Record<VerifyStatus, string> = {
    idle: "border-white/15 bg-obsidian-base/75 text-heading-ink",
    hashing: "border-indigo-glow/35 bg-indigo-glow/15 text-heading-ink",
    waiting: "border-warning/40 bg-warning/15 text-warning",
    verified: "border-success/40 bg-success/15 text-success",
    mismatch: "border-dark-error/45 bg-dark-error/15 text-dark-error",
  };

  return (
    <div
      ref={stageRef}
      onPointerMove={wakeHud}
      onClick={wakeHud}
      className="fixed inset-0 z-50 flex flex-col bg-obsidian-base text-heading-ink select-none"
    >
      {/* Main Video Stage Area (shrinks neatly on lg: desktop when right drawer is open) */}
      <div
        className={`relative flex min-h-0 flex-1 flex-col transition-all duration-300 ${
          chatDrawerOpen && activeConnection ? "lg:mr-[380px]" : ""
        }`}
      >
        {/* Fullscreen HTML5 Video Element */}
        <video
          ref={videoRef}
          id="video"
          playsInline
          preload="auto"
          onLoadedMetadata={wp.onVideoLoadedMetadata}
          onError={wp.onVideoError}
          className="h-full w-full bg-black object-contain"
        />

        {/* Auto-Hiding Minimal Top Bar */}
        <header
          onClick={e => e.stopPropagation()}
          className={`absolute inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-gradient-to-b from-obsidian-base/90 via-obsidian-base/70 to-transparent px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-md transition-opacity duration-300 ${
            showHud ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onLeaveTheatre}
              className="flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-heading-ink backdrop-blur-xl transition hover:bg-white/[0.16]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{activeConnection ? "Back to Chat" : "Back to Dashboard"}</span>
            </button>

            {wp.session && (
              <button
                type="button"
                onClick={handleCopyRoomCode}
                title="Copy Room Code"
                className="tabular-nums flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-glow/40 bg-indigo-glow/15 px-3 py-1.5 font-mono text-xs font-semibold tracking-wider text-heading-ink transition hover:bg-indigo-glow/25"
              >
                <span>ROOM {wp.session.code}</span>
                {copiedCode ? (
                  <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-label-slate" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="theatreFileInput"
              className="flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-heading-ink transition hover:border-cyan-glow/50 hover:bg-white/[0.15]"
            >
              <Upload className="h-3.5 w-3.5 text-cyan-glow" aria-hidden="true" />
              <span className="max-w-[140px] truncate">
                {wp.fileName && wp.fileName !== "No file selected"
                  ? wp.fileName
                  : "Select Video"}
              </span>
            </label>
            <input
              id="theatreFileInput"
              type="file"
              accept="video/*,video/mp4,video/webm"
              onChange={e => wp.selectFile(e.target.files?.[0] ?? null)}
              className="sr-only"
            />

            <div className="tabular-nums flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-deep-slate/80 px-3 py-1.5 font-mono text-xs text-heading-ink">
              <span
                className={`h-2 w-2 rounded-full ${
                  wp.wsConnected
                    ? wp.clockSynced
                      ? "bg-success"
                      : "bg-warning"
                    : "bg-dark-error"
                }`}
                aria-hidden="true"
              />
              <span>
                {wp.wsConnected && wp.clockSynced ? `${wp.rttMs} ms` : "Syncing"}
              </span>
              {wp.roomState && (
                <span className="hidden text-label-slate sm:inline">
                  • {wp.roomState.connectedCount}/{wp.roomState.maxDevices}
                </span>
              )}
            </div>
          </div>
        </header>

        {/* Pinned File Verification & Hashing HUD (shown until controls unlock or while hashing) */}
        {(!wp.controlsUnlocked || wp.showProgress || !wp.wsConnected) && (
          <div
            onClick={e => e.stopPropagation()}
            className="pointer-events-none absolute inset-x-0 top-20 z-10 flex justify-center px-4"
          >
            <div className="pointer-events-auto w-full max-w-lg rounded-2xl border border-white/[0.14] bg-deep-slate/85 p-4 shadow-[0_12px_40px_rgba(0,0,0,0.65)] backdrop-blur-2xl">
              {!wp.wsConnected && (
                <div className="mb-3 flex justify-center">
                  <DancingSpinner size="md" label="Connecting to theatre..." />
                </div>
              )}

              {wp.showProgress && (
                <div className="mb-3">
                  <div className="mb-1.5 flex justify-between text-xs tabular-nums text-label-slate">
                    <span>{wp.hashLabel}</span>
                    <span className="font-mono">{wp.hashPercent}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full border border-white/[0.1] bg-obsidian-base">
                    <div
                      style={{ width: `${wp.hashPercent}%` }}
                      className="h-full bg-gradient-to-r from-indigo-glow to-cyan-glow transition-[width] duration-150"
                    />
                  </div>
                  {wp.isHashing && (
                    <div className="mt-3 flex justify-center">
                      <DancingSpinner size="md" label="Verifying video fingerprint..." />
                    </div>
                  )}
                </div>
              )}

              <div
                role="status"
                aria-live="polite"
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${bannerStyles[wp.verifyStatus]}`}
              >
                {wp.verifyText}
              </div>

              {wp.fileName === "No file selected" && (
                <label
                  htmlFor="theatreFileInput"
                  className="mt-3 flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-light-primary px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-glow"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Choose Local Video File</span>
                </label>
              )}

              {wp.statusMessage.text && (
                <p
                  className={`mt-2 text-center text-xs ${
                    wp.statusMessage.isError ? "text-dark-error" : "text-label-slate"
                  }`}
                >
                  {wp.statusMessage.text}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Mobile Autoplay Unlock Overlay */}
        {wp.showTapOverlay && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-obsidian-base/80 backdrop-blur-sm">
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                wp.unlockTapPlay();
              }}
              className="min-h-[48px] cursor-pointer rounded-xl bg-light-primary px-6 py-3 text-sm font-semibold text-white shadow-xl hover:bg-indigo-glow"
            >
              Tap to unlock synchronized playback
            </button>
          </div>
        )}

        {/* Live Unread DM Toast Pill when Drawer is Closed (3.5s) */}
        {previewToast && !chatDrawerOpen && activeConnection && (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              setChatDrawerOpen(true);
            }}
            className="absolute bottom-36 right-4 z-30 flex max-w-[min(86vw,320px)] cursor-pointer items-center gap-2.5 rounded-2xl border border-white/15 bg-obsidian-base/75 px-3.5 py-2.5 text-left shadow-[0_8px_28px_rgba(0,0,0,0.6)] backdrop-blur-xl transition hover:border-cyan-glow/50"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-glow/25 text-cyan-glow">
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-cyan-glow">
                {previewToast.senderName}
              </p>
              <p className="truncate text-xs text-heading-ink">{previewToast.text}</p>
            </div>
          </button>
        )}

        {/* Floating Chat Drawer FAB */}
        {activeConnection && !chatDrawerOpen && (
          <button
            type="button"
            aria-label="Open chat drawer"
            onClick={e => {
              e.stopPropagation();
              setChatDrawerOpen(true);
            }}
            className={`absolute bottom-24 right-4 z-30 flex min-h-[46px] cursor-pointer items-center gap-2 rounded-full border border-white/20 bg-deep-slate/85 px-4 py-2 text-xs font-semibold text-heading-ink shadow-[0_8px_28px_rgba(0,0,0,0.65)] backdrop-blur-xl transition-all duration-300 hover:border-indigo-glow/60 hover:bg-indigo-glow/25 ${
              showHud || unreadWhileClosed > 0
                ? "opacity-100"
                : "pointer-events-none opacity-0"
            }`}
          >
            <MessageCircle className="h-4 w-4 text-cyan-glow" aria-hidden="true" />
            <span>Chat</span>
            {unreadWhileClosed > 0 && (
              <span className="tabular-nums flex h-5 min-w-[20px] items-center justify-center rounded-full bg-indigo-glow px-1.5 text-[10px] font-semibold text-white">
                {unreadWhileClosed > 99 ? "99+" : unreadWhileClosed}
              </span>
            )}
          </button>
        )}

        {/* Auto-Hiding Bottom Player Controls */}
        <footer
          onClick={e => e.stopPropagation()}
          className={`absolute inset-x-0 bottom-0 z-20 border-t border-white/[0.08] bg-gradient-to-t from-obsidian-base/95 via-obsidian-base/80 to-transparent px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md transition-opacity duration-300 ${
            showHud ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
          <input
            id="seek"
            type="range"
            min={0}
            max={wp.duration || 0}
            step={0.1}
            value={wp.currentTime}
            disabled={!wp.controlsUnlocked}
            aria-label="Seek position"
            onInput={e =>
              wp.setDraggingSeek(true, Number((e.target as HTMLInputElement).value))
            }
            onChange={e => wp.seekTo(Number(e.target.value))}
            className="h-6 w-full cursor-pointer accent-indigo-glow disabled:cursor-not-allowed disabled:opacity-40"
          />

          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!wp.controlsUnlocked}
                onClick={() => wp.seekBy(-10)}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1 rounded-xl border border-white/15 bg-deep-slate/80 px-3 py-1.5 text-xs font-medium text-heading-ink transition hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>-10s</span>
              </button>

              <button
                type="button"
                disabled={!wp.controlsUnlocked}
                onClick={wp.togglePlay}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl bg-light-primary px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-glow disabled:cursor-not-allowed disabled:opacity-40"
              >
                {wp.isPlaying ? (
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                )}
                <span>{wp.isPlaying ? "Pause" : "Play"}</span>
              </button>

              <button
                type="button"
                disabled={!wp.controlsUnlocked}
                onClick={() => wp.seekBy(10)}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1 rounded-xl border border-white/15 bg-deep-slate/80 px-3 py-1.5 text-xs font-medium text-heading-ink transition hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>+10s</span>
              </button>

              <button
                type="button"
                onClick={handleToggleFullscreen}
                aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1 rounded-xl border border-white/15 bg-deep-slate/80 px-3 py-1.5 text-xs font-medium text-heading-ink transition hover:bg-white/[0.12]"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {isFullscreen ? "Exit" : "Fullscreen"}
                </span>
              </button>
            </div>

            <span className="tabular-nums font-mono text-xs text-label-slate sm:text-sm">
              {formatTime(wp.currentTime)} / {formatTime(wp.duration)}
            </span>
          </div>
        </footer>
      </div>

      {/* Responsive Slide-Up Bottom Sheet (mobile) / Right-Hand Glass Drawer (lg: desktop) */}
      {chatDrawerOpen && activeConnection && (
        <aside
          onClick={e => e.stopPropagation()}
          aria-label="Theatre Chat Sheet"
          className="fixed inset-x-0 bottom-0 z-40 flex h-[62dvh] max-h-[540px] flex-col overflow-hidden rounded-t-3xl border-t border-white/[0.15] bg-obsidian-base/85 shadow-[0_-16px_48px_rgba(0,0,0,0.75)] backdrop-blur-2xl lg:inset-y-0 lg:right-0 lg:left-auto lg:h-full lg:max-h-none lg:w-[380px] lg:rounded-t-none lg:rounded-l-2xl lg:border-l lg:border-t-0"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-4 py-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-widest text-indigo-glow">
              Live Theatre Chat
            </span>
            <button
              type="button"
              aria-label="Close chat drawer"
              onClick={() => setChatDrawerOpen(false)}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-label-slate transition hover:bg-white/10 hover:text-heading-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <ChatThreadView
              embedded
              user={user}
              connection={activeConnection}
              messages={activeMessages}
              isOnline={isOnline}
              activeRoomCode={wp.session?.code || null}
              onJoinTheatreCode={onJoinTheatreCode}
            />
          </div>
        </aside>
      )}
    </div>
  );
}
