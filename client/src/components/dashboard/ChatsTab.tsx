import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Clock3,
  Copy,
  MessageCircle,
  Search,
  Share2,
  UserPlus,
  WifiOff,
  X,
} from "lucide-react";
import ChatThreadView from "@/components/dashboard/ChatThreadView";
import { DancingSpinner } from "@/components/ui/DancingSpinner";
import {
  acceptInvite,
  createInviteLink,
  declineInvite,
  resolveInviteToken,
  type ChatMessage,
  type ConnectionDoc,
  type InviteResolution,
} from "@/lib/chatStore";
import { type AppUser } from "@/lib/firebase";

interface ChatsTabProps {
  user: AppUser;
  connections: ConnectionDoc[];
  selectedPeerUid: string | null;
  activeMessages: ChatMessage[];
  isOnline: boolean;
  isLaunchingTheatre: boolean;
  activeRoomCode: string | null;
  pendingInviteToken: string | null;
  onSelectPeer: (peerUid: string | null, optimisticConn?: ConnectionDoc) => void;
  onConsumeInviteToken: () => void;
  onLaunchTheatre: (conn: ConnectionDoc) => void;
  onJoinTheatreCode: (code: string) => void;
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "WP";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function ChatsTab({
  user,
  connections,
  selectedPeerUid,
  activeMessages,
  isOnline,
  isLaunchingTheatre,
  activeRoomCode,
  pendingInviteToken,
  onSelectPeer,
  onConsumeInviteToken,
  onLaunchTheatre,
  onJoinTheatreCode,
}: ChatsTabProps) {
  const [search, setSearch] = useState("");
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(null);
  const [inviteSyncStatus, setInviteSyncStatus] = useState<"syncing" | "synced" | "queued">("syncing");
  const [inviteCreateError, setInviteCreateError] = useState<string | null>(null);
  const [toast, setToast] = useState("");

  const [resolvingInvite, setResolvingInvite] = useState(false);
  const [inviteResolution, setInviteResolution] = useState<InviteResolution | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [actingInvite, setActingInvite] = useState(false);

  const [copiedBannerLink, setCopiedBannerLink] = useState(false);

  const canWebShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(prev => (prev === msg ? "" : prev)), 2800);
  };

  const copyInviteUrlToClipboard = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedBannerLink(true);
      showToast("Invite link copied to clipboard (valid 24h)!");
      window.setTimeout(() => setCopiedBannerLink(false), 2000);
      return true;
    } catch {
      showToast("Clipboard blocked — copy the invite URL below.");
      return false;
    }
  };

  const shareInviteUrl = async (url: string) => {
    if (!canWebShare) return;
    try {
      await navigator.share({
        title: "Watchparty Chat Invite",
        text: `${user.displayName} invited you to chat & watch together on Watchparty.`,
        url,
      });
      showToast("Invite link shared!");
    } catch (shareErr: any) {
      if (shareErr?.name !== "AbortError") {
        await copyInviteUrlToClipboard(url);
      }
    }
  };

  useEffect(() => {
    if (!pendingInviteToken) {
      setInviteResolution(null);
      setInviteError(null);
      setResolvingInvite(false);
      return;
    }

    let cancelled = false;
    setResolvingInvite(true);
    setInviteError(null);

    resolveInviteToken(pendingInviteToken, user.uid)
      .then(res => {
        if (cancelled) return;
        if (res.state === "already_connected") {
          onConsumeInviteToken();
          onSelectPeer(res.peerUid, {
            peerUid: res.peerUid,
            displayName: res.invite.creatorUid === user.uid ? "Friend" : res.invite.creatorName,
            photoURL: res.invite.creatorUid === user.uid ? null : res.invite.creatorPhoto,
            chatId: res.chatId,
            lastMessageText: "",
            lastMessageAt: Date.now(),
            unreadCount: 0,
            connectedAt: Date.now(),
          });
          return;
        }
        setInviteResolution(res);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setInviteError(err?.message || "Could not verify invite link.");
        }
      })
      .finally(() => {
        if (!cancelled) setResolvingInvite(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pendingInviteToken, user.uid, onConsumeInviteToken, onSelectPeer]);

  const activeConnection = useMemo(
    () => connections.find(c => c.peerUid === selectedPeerUid) || null,
    [connections, selectedPeerUid]
  );

  const filteredConnections = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...connections].sort((a, b) => b.lastMessageAt - a.lastMessageAt);
    if (!q) return sorted;
    return sorted.filter(
      c =>
        c.displayName.toLowerCase().includes(q) ||
        c.lastMessageText.toLowerCase().includes(q)
    );
  }, [connections, search]);

  const handleInviteFriend = async () => {
    setInviteCreateError(null);
    if (!isOnline) {
      setInviteCreateError("Connect to the internet to create a verified shareable invite link.");
      return;
    }
    setCreatingInvite(true);
    try {
      const { inviteUrl } = await createInviteLink(user);
      setGeneratedInviteUrl(inviteUrl);
      setInviteSyncStatus("synced");
      setCopiedBannerLink(false);
      await copyInviteUrlToClipboard(inviteUrl);
    } catch (err: any) {
      setGeneratedInviteUrl(null);
      setInviteCreateError(err?.message || "Failed to create invite link.");
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleAcceptInvite = async () => {
    if (!inviteResolution || inviteResolution.state !== "valid") return;
    setActingInvite(true);
    setInviteError(null);
    try {
      await acceptInvite(inviteResolution.invite, user, (_chatId, conn) => {
        onConsumeInviteToken();
        setInviteResolution(null);
        onSelectPeer(conn.peerUid, conn);
      });
    } catch (err: any) {
      setInviteError(err?.message || "Failed to accept invite.");
    } finally {
      setActingInvite(false);
    }
  };

  const handleDeclineInvite = async () => {
    if (!inviteResolution || inviteResolution.state !== "valid") {
      onConsumeInviteToken();
      setInviteResolution(null);
      return;
    }
    setActingInvite(true);
    try {
      await declineInvite(inviteResolution.invite.token, user.uid);
    } catch {
      // Ignore decline failure if already updated
    } finally {
      setActingInvite(false);
      onConsumeInviteToken();
      setInviteResolution(null);
    }
  };

  if (activeConnection && !pendingInviteToken) {
    return (
      <ChatThreadView
        user={user}
        connection={activeConnection}
        messages={activeMessages}
        isOnline={isOnline}
        isLaunchingTheatre={isLaunchingTheatre}
        activeRoomCode={activeRoomCode}
        onBack={() => onSelectPeer(null)}
        onLaunchTheatre={() => onLaunchTheatre(activeConnection)}
        onJoinTheatreCode={onJoinTheatreCode}
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 md:max-w-4xl">
      {/* Inbox Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-label-slate">
            {isOnline ? (
              <>
                <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
                <span>Local-first IndexedDB + Cloud Sync</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                <span className="text-warning">Offline Mode — Cached Chats Ready</span>
              </>
            )}
          </div>
          <h1 className="mt-1 font-display text-[28px] font-bold leading-tight tracking-tight text-heading-ink md:text-[34px]">
            Chats
          </h1>
        </div>

        <button
          type="button"
          onClick={handleInviteFriend}
          disabled={creatingInvite}
          className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-indigo-glow/40 bg-light-primary/90 px-4 py-2 text-xs font-semibold text-white shadow-[0_0_20px_rgba(70,72,212,0.35)] transition hover:bg-indigo-glow disabled:opacity-60"
        >
          {creatingInvite ? (
            <DancingSpinner size="sm" />
          ) : (
            <>
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>Invite Friend</span>
            </>
          )}
        </button>
      </div>

      {/* Shareable Invite Banner when generated */}
      {generatedInviteUrl && (
        <div className="flex flex-col gap-3 rounded-xl border border-white/[0.14] bg-white/[0.06] p-4 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-semibold text-cyan-glow">
                Single-Use Invite Link Ready (24h TTL)
              </p>
              {inviteSyncStatus === "synced" ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-success/35 bg-success/15 px-2 py-0.5 text-[10px] font-medium text-success">
                  <Check className="h-2.5 w-2.5" aria-hidden="true" />
                  <span>Synced to cloud — ready to share</span>
                </span>
              ) : inviteSyncStatus === "syncing" ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-glow/35 bg-indigo-glow/15 px-2 py-0.5 text-[10px] font-medium text-indigo-glow">
                  <span>Syncing to cloud...</span>
                </span>
              ) : (
                <span className="rounded-full border border-warning/35 bg-warning/15 px-2 py-0.5 text-[10px] font-medium text-warning">
                  Queued offline — will sync when online
                </span>
              )}
            </div>
            <p className="mt-1 select-all break-all rounded-lg border border-white/[0.08] bg-obsidian-base/60 px-2.5 py-1.5 font-mono text-[11px] text-heading-ink">
              {generatedInviteUrl}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void copyInviteUrlToClipboard(generatedInviteUrl)}
              className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.08] px-3 text-xs font-medium text-heading-ink transition hover:border-cyan-glow/40 hover:bg-white/[0.15]"
            >
              {copiedBannerLink ? (
                <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copiedBannerLink ? "Copied" : "Copy Link"}</span>
            </button>
            {canWebShare && (
              <button
                type="button"
                onClick={() => void shareInviteUrl(generatedInviteUrl)}
                className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-light-primary px-3 text-xs font-semibold text-white transition hover:bg-indigo-glow"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Share</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss invite link banner"
              onClick={() => setGeneratedInviteUrl(null)}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-label-slate hover:bg-white/10 hover:text-heading-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {inviteCreateError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-dark-error/45 bg-dark-error/10 px-3.5 py-2.5 text-xs text-dark-error"
        >
          <p className="leading-relaxed">{inviteCreateError}</p>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setInviteCreateError(null)}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-dark-error/15"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {toast && (
        <p
          role="status"
          className="rounded-xl border border-cyan-glow/35 bg-cyan-glow/10 px-3.5 py-2.5 text-xs text-cyan-glow"
        >
          {toast}
        </p>
      )}

      {/* Connections Card */}
      <section className="relative overflow-hidden rounded-xl border border-white/[0.12] bg-white/[0.04] p-4 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl md:p-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-glow/40 to-transparent"
        />

        {/* Local Search */}
        <div className="relative mb-4">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-label-slate"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search remembered connections..."
            className="min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.05] pl-10 pr-4 text-sm text-heading-ink placeholder:text-label-slate/65 focus:border-indigo-glow focus:outline-none focus:ring-2 focus:ring-indigo-glow/25"
          />
        </div>

        {filteredConnections.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-10 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-indigo-glow/30 bg-indigo-glow/15 text-indigo-glow">
              <MessageCircle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-3 font-display text-base font-semibold text-heading-ink">
              {connections.length === 0 ? "No conversations yet" : "No matching chats"}
            </h2>
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-label-slate">
              {connections.length === 0
                ? "Generate a single-use 24-hour invite link to pair 1-on-1 with a friend and watch movies together."
                : "Try searching by another friend's name or message preview."}
            </p>
            {connections.length === 0 && (
              <button
                type="button"
                onClick={handleInviteFriend}
                disabled={creatingInvite}
                className="mt-4 flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-white/[0.08] px-4 py-2 text-xs font-medium text-heading-ink transition hover:border-indigo-glow/50 hover:bg-white/[0.14] disabled:opacity-60"
              >
                {creatingInvite ? (
                  <DancingSpinner size="sm" />
                ) : (
                  <>
                    <Share2 className="h-3.5 w-3.5 text-cyan-glow" aria-hidden="true" />
                    <span>Create First Invite Link</span>
                  </>
                )}
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {filteredConnections.map(conn => (
              <li key={conn.peerUid}>
                <button
                  type="button"
                  onClick={() => onSelectPeer(conn.peerUid)}
                  className="flex min-h-[64px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-white/[0.06]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {conn.photoURL ? (
                      <img
                        src={conn.photoURL}
                        alt={conn.displayName}
                        className="h-11 w-11 shrink-0 rounded-full border border-white/20 object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/20 bg-light-primary/25 font-mono text-xs font-semibold text-heading-ink">
                        {getInitials(conn.displayName)}
                      </span>
                    )}

                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-semibold text-heading-ink">
                        {conn.displayName}
                      </p>
                      <p
                        className={`mt-0.5 truncate text-xs ${
                          conn.unreadCount > 0 ? "font-medium text-heading-ink" : "text-label-slate"
                        }`}
                      >
                        {conn.lastMessageText || "Tap to open conversation"}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <span className="tabular-nums text-[11px] text-label-slate">
                      {formatRelativeTime(conn.lastMessageAt)}
                    </span>
                    {conn.unreadCount > 0 && (
                      <span className="tabular-nums flex h-5 min-w-[20px] items-center justify-center rounded-full bg-indigo-glow px-1.5 text-[11px] font-semibold text-white shadow-[0_0_10px_rgba(99,102,241,0.55)]">
                        {conn.unreadCount > 99 ? "99+" : conn.unreadCount}
                      </span>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Invite Accept / Expiry Gate Modal */}
      {pendingInviteToken && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chat Invite Gate"
          className="fixed inset-0 z-50 flex items-center justify-center bg-obsidian-base/75 px-4 backdrop-blur-md"
        >
          <div className="w-full max-w-sm rounded-2xl border border-white/[0.14] bg-deep-slate/95 p-6 shadow-[0_16px_48px_rgba(0,0,0,0.75)] backdrop-blur-2xl">
            {resolvingInvite ? (
              <div className="flex justify-center py-4">
                <DancingSpinner
                  size="md"
                  withGlassCard={false}
                  label="Checking invite link..."
                />
              </div>
            ) : inviteError ? (
              <div className="text-center">
                <h2 className="font-display text-lg font-semibold text-dark-error">
                  Unable to Load Invite
                </h2>
                <p className="mt-2 text-xs text-label-slate">{inviteError}</p>
                <button
                  type="button"
                  onClick={onConsumeInviteToken}
                  className="mt-5 min-h-[44px] w-full cursor-pointer rounded-xl border border-white/15 bg-white/[0.08] px-4 text-sm font-medium text-heading-ink hover:bg-white/[0.15]"
                >
                  Return to Chats
                </button>
              </div>
            ) : inviteResolution?.state === "valid" ? (
              <div className="text-center">
                {inviteResolution.invite.creatorPhoto ? (
                  <img
                    src={inviteResolution.invite.creatorPhoto}
                    alt={inviteResolution.invite.creatorName}
                    className="mx-auto h-14 w-14 rounded-full border border-white/25 object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-white/25 bg-light-primary/25 font-mono text-base font-semibold text-heading-ink">
                    {getInitials(inviteResolution.invite.creatorName)}
                  </span>
                )}
                <p className="mt-4 text-[11px] font-semibold uppercase tracking-widest text-indigo-glow">
                  Single-Use Invite
                </p>
                <h2 className="mt-1 font-display text-lg font-semibold text-heading-ink">
                  Chat Request from {inviteResolution.invite.creatorName}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-label-slate">
                  Accepting pairs your accounts permanently for 1-on-1 messaging and synced Fullscreen Theatre rooms.
                </p>

                <div className="mt-6 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={actingInvite}
                    onClick={handleDeclineInvite}
                    className="flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-4 text-sm font-medium text-label-slate transition hover:bg-white/[0.12] hover:text-heading-ink disabled:opacity-50"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    <span>Decline</span>
                  </button>
                  <button
                    type="button"
                    disabled={actingInvite}
                    onClick={handleAcceptInvite}
                    className="flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-light-primary px-4 text-sm font-semibold text-white shadow-[0_0_20px_rgba(70,72,212,0.45)] transition hover:bg-indigo-glow disabled:opacity-50"
                  >
                    {actingInvite ? (
                      <DancingSpinner size="sm" />
                    ) : (
                      <>
                        <Check className="h-4 w-4" aria-hidden="true" />
                        <span>Accept</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : inviteResolution?.state === "expired" ? (
              <div className="text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-warning/35 bg-warning/15 text-warning">
                  <Clock3 className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="mt-3 font-display text-lg font-semibold text-heading-ink">
                  Invite Link Expired
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-label-slate">
                  Invite links automatically expire after 24 hours. Ask your friend to generate a fresh invite from Chats.
                </p>
                <button
                  type="button"
                  onClick={onConsumeInviteToken}
                  className="mt-5 min-h-[44px] w-full cursor-pointer rounded-xl bg-light-primary px-4 text-sm font-semibold text-white hover:bg-indigo-glow"
                >
                  Back to Chats
                </button>
              </div>
            ) : (
              <div className="text-center">
                <h2 className="font-display text-lg font-semibold text-heading-ink">
                  {inviteResolution?.state === "self"
                    ? "Your Invite Link"
                    : inviteResolution?.state === "declined"
                      ? "Invite Declined"
                      : inviteResolution?.state === "already_used"
                        ? "Invite Already Used"
                        : "Invite link not found or expired"}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-label-slate">
                  {inviteResolution?.state === "self"
                    ? "Share this URL with a friend so they can accept and start chatting with you."
                    : "Each invite link is single-use and valid for 24 hours."}
                </p>
                <button
                  type="button"
                  onClick={onConsumeInviteToken}
                  className="mt-5 min-h-[44px] w-full cursor-pointer rounded-xl border border-white/15 bg-white/[0.08] px-4 text-sm font-medium text-heading-ink hover:bg-white/[0.15]"
                >
                  Back to Chats
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
