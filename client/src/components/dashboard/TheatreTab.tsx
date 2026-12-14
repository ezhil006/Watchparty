import { useState } from "react";
import { Check, Copy, Play, Share2, Wifi } from "lucide-react";
import TheatreCard from "@/components/dashboard/TheatreCard";
import { DancingSpinner } from "@/components/ui/DancingSpinner";
import type { RoomState, SessionInfo, VerifyStatus } from "@/hooks/useWatchParty";

export const RECENT_SESSIONS_KEY = "watchparty_recent_sessions";

export interface RecentSessionEntry {
  code: string;
  role: "host" | "guest";
  time: number;
}

export function loadRecentSessions(): RecentSessionEntry[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        item =>
          item &&
          typeof item.code === "string" &&
          (item.role === "host" || item.role === "guest") &&
          typeof item.time === "number"
      )
      .slice(0, 5);
  } catch {
    return [];
  }
}

export function saveRecentSession(code: string, role: "host" | "guest"): RecentSessionEntry[] {
  const existing = loadRecentSessions().filter(item => item.code !== code);
  const next: RecentSessionEntry[] = [{ code, role, time: Date.now() }, ...existing].slice(0, 5);
  try {
    window.localStorage.setItem(RECENT_SESSIONS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

function formatRelativeTime(timestamp: number) {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

interface TheatreTabProps {
  initialJoinCode?: string;
  wsConnected: boolean;
  clockSynced: boolean;
  isRoomPending?: boolean;
  errorMessage?: string;
  rttMs: number;
  offsetMs: number;
  session: SessionInfo | null;
  roomState: RoomState | null;
  verifyStatus: VerifyStatus;
  recentSessions: RecentSessionEntry[];
  onClearError?: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => boolean;
}

export default function TheatreTab({
  initialJoinCode = "",
  wsConnected,
  clockSynced,
  isRoomPending = false,
  errorMessage,
  rttMs,
  offsetMs,
  session,
  roomState,
  verifyStatus,
  recentSessions,
  onClearError,
  onCreateRoom,
  onJoinRoom,
}: TheatreTabProps) {
  const [toast, setToast] = useState("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(prev => (prev === message ? "" : prev)), 2200);
  };

  const activeCode = session?.code || recentSessions[0]?.code || "";
  const inviteUrl = activeCode
    ? `${window.location.origin}/?room=${activeCode}`
    : window.location.origin;

  const handleShareInvite = async () => {
    const shareTitle = activeCode ? `Join my Watchparty (${activeCode})` : "Watchparty";
    const shareText = activeCode
      ? `Open Watchparty and enter room code ${activeCode} to watch in sync.`
      : "Join me on Watchparty for synchronized local movie playback.";

    if (navigator.share) {
      try {
        await navigator.share({ title: shareTitle, text: shareText, url: inviteUrl });
        showToast("Invite shared!");
        return;
      } catch (err: any) {
        if (err?.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(inviteUrl);
      showToast(activeCode ? `Copied room invite (${activeCode})` : "Copied Watchparty link");
    } catch {
      showToast("Copy failed — share the room code directly.");
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      showToast(`Copied room code ${code}`);
      window.setTimeout(() => setCopiedCode(prev => (prev === code ? null : prev)), 1800);
    } catch {
      showToast("Clipboard unavailable.");
    }
  };

  const peerCap = roomState
    ? `${roomState.connectedCount} / ${roomState.maxDevices} CAP`
    : "0 / 2 CAP";
  const roomSlotLabel = session
    ? session.role === "host"
      ? "Host Ready"
      : "Guest Joined"
    : "Unassigned";

  const verifyLabel =
    verifyStatus === "verified"
      ? "Verified"
      : verifyStatus === "mismatch"
        ? "Mismatch"
        : verifyStatus === "waiting"
          ? "Waiting"
          : verifyStatus === "hashing"
            ? "Hashing"
            : "Idle";

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 md:max-w-4xl">
      <div>
        <div className="flex items-center gap-2 text-xs font-medium text-label-slate">
          <span
            className={`h-2 w-2 rounded-full ${wsConnected ? "bg-success" : "bg-warning"}`}
            aria-hidden="true"
          />
          <span>
            {wsConnected
              ? "Sync engine online • 2-device peer ready"
              : "Reconnecting WebSocket sync engine..."}
          </span>
        </div>
        <h1 className="mt-1 font-display text-[28px] font-bold leading-tight tracking-tight text-heading-ink md:text-[34px]">
          Theatre
        </h1>
        <p className="mt-1 text-xs text-label-slate md:text-sm">
          Host or join an encrypted 2-device local video theatre without uploading media.
        </p>
      </div>

      {/* Standalone 2-State THEATRE Card */}
      <TheatreCard
        initialJoinCode={initialJoinCode}
        isConnecting={isRoomPending}
        errorMessage={errorMessage}
        onClearError={onClearError}
        onCreateRoom={onCreateRoom}
        onJoinRoom={onJoinRoom}
      />

      {/* Telemetry + Recent Sessions */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
        {/* Sync Telemetry Card */}
        <section className="relative overflow-hidden rounded-xl border border-white/[0.12] bg-white/[0.04] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl md:col-span-5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-glow/50 to-transparent"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wifi className="h-4 w-4 text-cyan-glow" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-heading-ink">
                Sync Telemetry
              </h2>
            </div>
            <span className="tabular-nums rounded-full border border-indigo-glow/35 bg-indigo-glow/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-glow">
              {peerCap}
            </span>
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-3">
              <dt className="text-[11px] text-label-slate">RTT Ping</dt>
              <dd className="tabular-nums mt-1 font-mono text-sm font-semibold text-heading-ink">
                {wsConnected && clockSynced ? `${rttMs} ms` : "-- ms"}
              </dd>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-3">
              <dt className="text-[11px] text-label-slate">Clock Offset</dt>
              <dd className="tabular-nums mt-1 font-mono text-sm font-semibold text-heading-ink">
                {wsConnected && clockSynced ? `${offsetMs >= 0 ? "+" : ""}${offsetMs} ms` : "--"}
              </dd>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-3">
              <dt className="text-[11px] text-label-slate">Room Slot</dt>
              <dd className="mt-1 font-medium text-heading-ink">{roomSlotLabel}</dd>
            </div>
            <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-3">
              <dt className="text-[11px] text-label-slate">SHA-256 Match</dt>
              <dd
                className={`mt-1 font-medium ${
                  verifyStatus === "verified"
                    ? "text-success"
                    : verifyStatus === "mismatch"
                      ? "text-dark-error"
                      : "text-heading-ink"
                }`}
              >
                {verifyLabel}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={handleShareInvite}
            className="mt-4 flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.08] px-4 py-2.5 text-sm font-medium text-heading-ink transition hover:border-indigo-glow/50 hover:bg-white/[0.14]"
          >
            <Share2 className="h-4 w-4 text-cyan-glow" aria-hidden="true" />
            <span>Share Room Invite</span>
          </button>

          {toast && (
            <p
              role="status"
              className="mt-3 rounded-lg border border-cyan-glow/30 bg-cyan-glow/10 px-3 py-2 text-center text-xs text-cyan-glow"
            >
              {toast}
            </p>
          )}
        </section>

        {/* Recent Sessions List */}
        <section className="rounded-xl border border-white/[0.12] bg-white/[0.04] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl md:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-heading-ink">
              Recent Theatre Sessions
            </h2>
            <span className="tabular-nums font-mono text-xs text-label-slate">
              {recentSessions.length} / 5
            </span>
          </div>

          {isRoomPending ? (
            <div className="mt-5 flex justify-center py-4">
              <DancingSpinner size="md" label="Connecting to theatre..." />
            </div>
          ) : recentSessions.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-6 text-center">
              <p className="text-sm font-medium text-heading-ink">No recent rooms yet</p>
              <p className="mt-1 text-xs text-label-slate">
                Launch a new Theatre session or enter a 6-character code above to start watching.
              </p>
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {recentSessions.map(entry => (
                <li
                  key={`${entry.code}-${entry.time}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="tabular-nums rounded-lg border border-white/15 bg-deep-slate/80 px-2.5 py-1.5 font-mono text-sm font-semibold tracking-widest text-heading-ink">
                      {entry.code}
                    </span>
                    <div>
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                          entry.role === "host"
                            ? "bg-indigo-glow/20 text-indigo-glow"
                            : "bg-cyan-glow/15 text-cyan-glow"
                        }`}
                      >
                        {entry.role}
                      </span>
                      <p className="tabular-nums mt-0.5 text-[11px] text-label-slate">
                        {formatRelativeTime(entry.time)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyCode(entry.code)}
                      className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs font-medium text-label-slate transition hover:bg-white/[0.12] hover:text-heading-ink"
                    >
                      {copiedCode === entry.code ? (
                        <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Copy</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onJoinRoom(entry.code)}
                      className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-light-primary px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-glow"
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>Rejoin</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
