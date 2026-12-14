import { Play } from "lucide-react";
import { DancingSpinner } from "@/components/ui/DancingSpinner";
import type { AppUser } from "@/lib/firebase";

interface TopHeaderProps {
  user: AppUser;
  wsConnected: boolean;
  clockSynced: boolean;
  rttMs: number;
  inRoom?: boolean;
  onProfileClick: () => void;
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "WP";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function TopHeader({
  user,
  wsConnected,
  clockSynced,
  rttMs,
  inRoom = false,
  onProfileClick,
}: TopHeaderProps) {
  const firstName = user.displayName.trim().split(/\s+/)[0] || "Viewer";
  const initials = getInitials(user.displayName || user.email);

  const dotClass = !wsConnected
    ? "bg-dark-error"
    : !clockSynced || rttMs > 400
      ? "bg-warning"
      : "bg-success";

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-obsidian-base/60 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5 md:px-8">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-glow/30 bg-light-primary/20 text-indigo-glow">
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
          </span>
          <span className="font-display text-lg font-bold tracking-tight text-heading-ink">
            Watchparty
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <div
            id="syncPill"
            title="Live WebSocket round-trip latency"
            className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs tabular-nums text-label-slate"
          >
            <span id="connDot" className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
            <span className="hidden text-label-slate/80 md:inline">WebSocket</span>
            <span id="syncStats" className="font-mono font-medium text-heading-ink">
              {!wsConnected ? (
                "Offline"
              ) : !clockSynced ? (
                <DancingSpinner size="sm" label="Syncing" />
              ) : (
                `${rttMs} ms`
              )}
            </span>
          </div>

          <button
            type="button"
            onClick={onProfileClick}
            disabled={inRoom}
            title={inRoom ? "Leave room to view Profile" : `Open profile (${user.email})`}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.04] p-1 pr-1 md:pr-3 text-xs font-medium text-heading-ink transition hover:border-white/20 hover:bg-white/[0.08] disabled:cursor-default disabled:opacity-75"
          >
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName}
                className="h-7 w-7 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-light-primary/35 font-display text-[11px] font-semibold text-heading-ink">
                {initials}
              </span>
            )}
            <span className="hidden max-w-[110px] truncate md:inline">{firstName}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
