import { useState } from "react";
import { Check, Copy, Play, Share2, Wifi } from "lucide-react";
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

interface ConnectionsTabProps {
  wsConnected: boolean;
  clockSynced: boolean;
  rttMs: number;
  offsetMs: number;
  session: SessionInfo | null;
  roomState: RoomState | null;
  verifyStatus: VerifyStatus;
  recentSessions: RecentSessionEntry[];
  onRejoinRoom: (code: string) => void;
}

export default function ConnectionsTab({
  wsConnected,
  clockSynced,
  rttMs,
  offsetMs,
  session,
  roomState,
  verifyStatus,
  recentSessions,
  onRejoinRoom,
}: ConnectionsTabProps) {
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
        showToast("Invite shared.");
        return;
      } catch {
        // fallback to clipboard if user cancelled or share unsupported
      }
    }

    try {
      await navigator.clipboard.writeText(inviteUrl);
      showToast(activeCode ? `Invite link for ${activeCode} copied.` : "App link copied.");
    } catch {
      showToast("Unable to access clipboard.");
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      showToast(`Copied room code ${code}.`);
      window.setTimeout(() => setCopiedCode(prev => (prev === code ? null : prev)), 1500);
    } catch {
      showToast("Unable to copy code.");
    }
  };

  const roomSlotLabel = session
    ? session.role === "host"
      ? roomState?.connectedCount === 2
        ? "Host Ready"
        : "Host Waiting"
      : "Guest"
    : "Unassigned";

  const shaLabel =
    verifyStatus === "verified"
      ? "Matched"
      : verifyStatus === "mismatch"
        ? "Mismatch"
        : verifyStatus === "waiting"
          ? "Waiting Peer"
          : verifyStatus === "hashing"
            ? "Hashing..."
            : "No File";

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 md:max-w-4xl md:grid md:grid-cols-12">
      {/* Sync Telemetry Card */}
      <section className="relative overflow-hidden rounded-xl border border-white/[0.12] bg-white/[0.04] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl md:col-span-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-glow/70 to-transparent"
        />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wifi className="h-4 w-4 text-cyan-glow" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-heading-ink">
              Sync Telemetry
            </h2>
          </div>
          <span className="rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-glow">
            2 / 2 CAP
          </span>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-white/[0.08] bg-deep-slate/70 p-3">
            <dt className="text-[11px] text-label-slate">RTT Ping</dt>
            <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-heading-ink">
              {wsConnected && clockSynced ? `${rttMs} ms` : wsConnected ? "Syncing" : "Offline"}
            </dd>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-deep-slate/70 p-3">
            <dt className="text-[11px] text-label-slate">Clock Offset</dt>
            <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-heading-ink">
              {wsConnected && clockSynced
                ? `${offsetMs >= 0 ? "+" : ""}${offsetMs} ms`
                : "--"}
            </dd>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-deep-slate/70 p-3">
            <dt className="text-[11px] text-label-slate">Room Slot</dt>
            <dd className="mt-1 text-sm font-medium text-heading-ink">{roomSlotLabel}</dd>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-deep-slate/70 p-3">
            <dt className="text-[11px] text-label-slate">SHA-256 Match</dt>
            <dd
              className={`mt-1 text-sm font-medium ${
                verifyStatus === "verified"
                  ? "text-success"
                  : verifyStatus === "mismatch"
                    ? "text-dark-error"
                    : "text-heading-ink"
              }`}
            >
              {shaLabel}
            </dd>
          </div>
        </dl>

        <button
          type="button"
          onClick={handleShareInvite}
          className="mt-4 flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-light-primary px-4 py-2.5 text-sm font-medium text-heading-ink transition hover:bg-indigo-glow active:translate-y-px"
        >
          <Share2 className="h-4 w-4" aria-hidden="true" />
          <span>Share Invite</span>
        </button>

        {toast && (
          <p role="status" aria-live="polite" className="mt-3 text-center text-xs text-success">
            {toast}
          </p>
        )}
      </section>

      {/* Recent Sessions List */}
      <section className="rounded-xl border border-white/[0.12] bg-white/[0.04] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl md:col-span-7">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-heading-ink">
            Recent Sessions
          </h2>
          <span className="text-xs text-label-slate">Last 5 rooms</span>
        </div>

        {recentSessions.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-white/[0.12] bg-deep-slate/45 p-6 text-center">
            <p className="text-sm text-label-slate">No recent watch sessions yet.</p>
            <p className="mt-1 text-xs text-label-slate/70">
              Create or join a room from the Home tab to see quick rejoin links here.
            </p>
          </div>
        ) : (
          <ul className="mt-4 flex flex-col gap-2.5">
            {recentSessions.map(item => (
              <li
                key={item.code}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-deep-slate/70 px-3.5 py-3"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm font-semibold tracking-[0.15em] text-cyan-glow">
                    {item.code}
                  </span>
                  <span className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[11px] capitalize text-label-slate">
                    {item.role}
                  </span>
                  <span className="text-xs text-label-slate/80">
                    {formatRelativeTime(item.time)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyCode(item.code)}
                    aria-label={`Copy room code ${item.code}`}
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1 text-xs font-medium text-heading-ink transition hover:bg-white/[0.1]"
                  >
                    {copiedCode === item.code ? (
                      <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRejoinRoom(item.code)}
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg bg-light-primary/90 px-3 py-1 text-xs font-medium text-heading-ink transition hover:bg-indigo-glow"
                  >
                    <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                    <span>Rejoin</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
