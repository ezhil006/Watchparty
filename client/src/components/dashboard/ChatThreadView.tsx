import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Film,
  Reply,
  RotateCcw,
  Send,
  SmilePlus,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { DancingSpinner } from "@/components/ui/DancingSpinner";
import {
  discardOutboxMessage,
  markMessagesAsRead,
  QUICK_REACTIONS,
  retryOutboxMessage,
  sendMessageWithOutbox,
  toggleReactionWithOutbox,
  unsendMessage,
  type ChatMessage,
  type ConnectionDoc,
} from "@/lib/chatStore";
import { type AppUser } from "@/lib/firebase";
import { getOutboxItems, type OutboxItem } from "@/lib/outboxQueue";

interface ChatThreadViewProps {
  user: AppUser;
  connection: ConnectionDoc;
  messages: ChatMessage[];
  isOnline: boolean;
  embedded?: boolean;
  isLaunchingTheatre?: boolean;
  activeRoomCode?: string | null;
  onBack?: () => void;
  onLaunchTheatre?: () => void;
  onJoinTheatreCode?: (code: string) => void;
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "WP";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatMessageTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function ChatThreadView({
  user,
  connection,
  messages,
  isOnline,
  embedded = false,
  isLaunchingTheatre = false,
  activeRoomCode = null,
  onBack,
  onLaunchTheatre,
  onJoinTheatreCode,
}: ChatThreadViewProps) {
  const [outboxItems, setOutboxItems] = useState<OutboxItem[]>([]);
  const [draft, setDraft] = useState("");
  const [replyTarget, setReplyTarget] = useState<{
    msgId: string;
    senderName: string;
    text: string;
  } | null>(null);
  const [activePickerMsgId, setActivePickerMsgId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [keyboardOffset, setKeyboardOffset] = useState(0);

  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastTapRef = useRef<{ msgId: string; ts: number }>({ msgId: "", ts: 0 });
  const prevCountRef = useRef(0);

  const refreshOutbox = useCallback(async () => {
    const items = await getOutboxItems(user.uid, connection.chatId);
    setOutboxItems(items);
  }, [user.uid, connection.chatId]);

  useEffect(() => {
    void refreshOutbox();
    const handler = () => {
      void refreshOutbox();
    };
    window.addEventListener("watchparty-outbox-changed", handler);
    return () => window.removeEventListener("watchparty-outbox-changed", handler);
  }, [refreshOutbox]);

  // Adjust composer safely when software keyboard opens in standalone PWA mode.
  useEffect(() => {
    if (embedded || typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    const updateOffset = () => {
      const diff = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffset(diff > 40 ? diff : 0);
    };
    vv.addEventListener("resize", updateOffset);
    vv.addEventListener("scroll", updateOffset);
    return () => {
      vv.removeEventListener("resize", updateOffset);
      vv.removeEventListener("scroll", updateOffset);
    };
  }, [embedded]);

  const mergedMessages = useMemo(() => {
    const byId = new Map<string, ChatMessage>();
    for (const msg of messages) {
      byId.set(msg.id, {
        ...msg,
        reactions: msg.reactions ? { ...msg.reactions } : {},
      });
    }

    for (const item of outboxItems) {
      if (item.kind === "message") {
        const existing = byId.get(item.payload.id);
        if (!existing) {
          byId.set(item.payload.id, {
            id: item.payload.id,
            senderUid: item.payload.senderUid,
            type: item.payload.type,
            text: item.payload.text,
            theatreCode: item.payload.theatreCode,
            replyTo: item.payload.replyTo || null,
            reactions: {},
            clientCreatedAt: item.payload.clientCreatedAt,
            status: item.status === "failed" ? "failed" : "pending",
            errorMessage: item.errorMessage,
          });
        } else if (item.status === "failed") {
          existing.status = "failed";
          existing.errorMessage = item.errorMessage;
        }
      } else if (item.kind === "reaction") {
        const target = byId.get(item.msgId);
        if (target && !target.deleted) {
          const nextReactions = { ...(target.reactions || {}) };
          if (item.emoji === null) {
            delete nextReactions[item.uid];
          } else {
            nextReactions[item.uid] = item.emoji;
          }
          target.reactions = nextReactions;
        }
      }
    }

    return Array.from(byId.values()).sort((a, b) => a.clientCreatedAt - b.clientCreatedAt);
  }, [messages, outboxItems]);

  // Auto mark incoming unread messages as read while thread is open.
  useEffect(() => {
    if (messages.length === 0) return;
    void markMessagesAsRead(user.uid, connection.peerUid, connection.chatId, messages);
  }, [user.uid, connection.peerUid, connection.chatId, messages]);

  // Scroll to bottom when new messages arrive.
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const isInitial = prevCountRef.current === 0;
    const added = mergedMessages.length > prevCountRef.current;
    prevCountRef.current = mergedMessages.length;
    if (isInitial || added) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: isInitial ? "auto" : "smooth",
      });
    }
  }, [mergedMessages.length]);

  const handleSend = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    const pendingReply = replyTarget;
    setDraft("");
    setReplyTarget(null);
    setActivePickerMsgId(null);
    await sendMessageWithOutbox({
      user,
      peerUid: connection.peerUid,
      chatId: connection.chatId,
      type: "text",
      text: trimmed,
      replyTo: pendingReply,
    });
    inputRef.current?.focus();
  };

  const handleReaction = async (msg: ChatMessage, emoji: string) => {
    if (msg.deleted) return;
    setActivePickerMsgId(null);
    await toggleReactionWithOutbox({
      userUid: user.uid,
      chatId: connection.chatId,
      msgId: msg.id,
      emoji,
      currentReactions: msg.reactions,
    });
  };

  const handleBubbleTap = (msg: ChatMessage) => {
    if (msg.deleted || msg.status === "failed") return;
    const now = Date.now();
    if (lastTapRef.current.msgId === msg.id && now - lastTapRef.current.ts < 300) {
      lastTapRef.current = { msgId: "", ts: 0 };
      void handleReaction(msg, "❤️");
    } else {
      lastTapRef.current = { msgId: msg.id, ts: now };
    }
  };

  const handleScrollToMessage = (msgId: string) => {
    const targetEl = document.getElementById(`msg-${msgId}`);
    if (!targetEl) return;
    targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedMsgId(msgId);
    window.setTimeout(() => {
      setHighlightedMsgId(prev => (prev === msgId ? null : prev));
    }, 1400);
  };

  const latestMsgId = mergedMessages[mergedMessages.length - 1]?.id;

  return (
    <div
      className={`flex min-h-0 flex-col ${
        embedded
          ? "h-full"
          : "mx-auto h-[calc(100dvh-10.5rem)] min-h-[420px] w-full max-w-md overflow-hidden rounded-xl border border-white/[0.12] bg-white/[0.04] shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl md:max-w-3xl"
      }`}
    >
      {/* Top specular hairline on standalone card */}
      {!embedded && (
        <div
          aria-hidden="true"
          className="h-px w-full shrink-0 bg-gradient-to-r from-transparent via-indigo-glow/40 to-transparent"
        />
      )}

      {/* Thread Header */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-obsidian-base/40 px-3.5 py-2.5 backdrop-blur-xl">
        <div className="flex min-w-0 items-center gap-2.5">
          {!embedded && onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Chats"
              className="flex min-h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-heading-ink transition hover:bg-white/[0.12]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          {connection.photoURL ? (
            <img
              src={connection.photoURL}
              alt={connection.displayName}
              className="h-9 w-9 shrink-0 rounded-full border border-white/20 object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/20 bg-light-primary/25 font-mono text-xs font-semibold text-heading-ink">
              {getInitials(connection.displayName)}
            </span>
          )}

          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-semibold text-heading-ink">
              {connection.displayName}
            </h2>
            <div className="flex items-center gap-1.5 text-[11px]">
              {!isOnline ? (
                <span className="inline-flex items-center gap-1 text-warning">
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  <span>Offline Queue Active</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-label-slate">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                  <span>Encrypted Peer Sync</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {!embedded && onLaunchTheatre && (
          <button
            type="button"
            disabled={isLaunchingTheatre}
            onClick={onLaunchTheatre}
            className="flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-indigo-glow/50 bg-light-primary/90 px-3.5 py-1.5 text-xs font-semibold tracking-wider text-white shadow-[0_0_18px_rgba(99,102,241,0.35)] transition hover:bg-indigo-glow disabled:opacity-60"
          >
            {isLaunchingTheatre ? (
              <DancingSpinner size="sm" />
            ) : (
              <>
                <Film className="h-3.5 w-3.5" aria-hidden="true" />
                <span>THEATRE</span>
              </>
            )}
          </button>
        )}
      </header>

      {/* Message Stream */}
      <div
        ref={listRef}
        onClick={() => setActivePickerMsgId(null)}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-4"
      >
        {mergedMessages.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-heading-ink">
              You and {connection.displayName} are connected
            </p>
            <p className="mt-1 max-w-xs text-xs text-label-slate">
              Messages save locally to IndexedDB first and sync automatically—even offline.
            </p>
          </div>
        ) : (
          mergedMessages.map(msg => {
            const isMine = msg.senderUid === user.uid;
            const reactionEntries = Object.entries(msg.reactions || {});
            const isPickerOpen = activePickerMsgId === msg.id;
            const isHighlighted = highlightedMsgId === msg.id;

            return (
              <div
                key={msg.id}
                id={`msg-${msg.id}`}
                className={`group flex flex-col ${isMine ? "items-end" : "items-start"}`}
              >
                <div
                  className={`relative flex max-w-[85%] items-end gap-1.5 ${
                    isMine ? "flex-row-reverse" : "flex-row"
                  }`}
                >
                  {/* Bubble */}
                  <div
                    onClick={e => {
                      e.stopPropagation();
                      handleBubbleTap(msg);
                    }}
                    className={`relative rounded-2xl border px-3.5 py-2.5 text-sm transition-all duration-300 ${
                      isHighlighted ? "ring-2 ring-cyan-glow" : ""
                    } ${
                      msg.deleted
                        ? "border-white/10 bg-white/[0.03] italic text-label-slate"
                        : isMine
                          ? "border-white/20 bg-light-primary/85 text-white shadow-[0_4px_16px_rgba(70,72,212,0.28)]"
                          : "border-white/[0.12] bg-white/[0.06] text-heading-ink backdrop-blur-xl"
                    }`}
                  >
                    {/* Reply quote */}
                    {msg.replyTo && !msg.deleted && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          handleScrollToMessage(msg.replyTo!.msgId);
                        }}
                        className="mb-2 block w-full cursor-pointer rounded-lg border-l-2 border-cyan-glow bg-black/25 px-2.5 py-1.5 text-left transition hover:bg-black/35"
                      >
                        <p className="text-[10px] font-semibold text-cyan-glow">
                          {msg.replyTo.senderName}
                        </p>
                        <p className="truncate text-[11px] text-white/80">{msg.replyTo.text}</p>
                      </button>
                    )}

                    {/* Content */}
                    {msg.type === "theatre_invite" && !msg.deleted ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center gap-2">
                          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/20 bg-white/10">
                            <Film className="h-3.5 w-3.5 text-cyan-glow" aria-hidden="true" />
                          </span>
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-widest text-white/75">
                              Theatre Invite
                            </p>
                            <p className="tabular-nums font-mono text-sm font-semibold tracking-widest text-white">
                              {msg.theatreCode || "------"}
                            </p>
                          </div>
                        </div>
                        <p className="text-xs text-white/90">{msg.text}</p>
                        {msg.theatreCode && onJoinTheatreCode && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              onJoinTheatreCode(msg.theatreCode!);
                            }}
                            disabled={activeRoomCode === msg.theatreCode}
                            className="flex min-h-[36px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/25 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25 disabled:cursor-default disabled:border-success/40 disabled:bg-success/20 disabled:text-success"
                          >
                            <Film className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {activeRoomCode === msg.theatreCode
                                ? "Currently In Room"
                                : "Join Theatre"}
                            </span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.text}</p>
                    )}

                    {/* Timestamp & Delivery Status */}
                    <div
                      className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] ${
                        isMine ? "text-white/75" : "text-label-slate"
                      }`}
                    >
                      <span className="tabular-nums">{formatMessageTime(msg.clientCreatedAt)}</span>
                      {isMine && !msg.deleted && (
                        <>
                          {msg.status === "pending" && (
                            <Clock
                              className="h-3 w-3 text-warning"
                              aria-label="Pending in offline outbox"
                            />
                          )}
                          {msg.status === "sent" && (
                            <Check className="h-3 w-3 text-white/80" aria-label="Sent" />
                          )}
                          {msg.status === "read" && (
                            <CheckCheck
                              className="h-3.5 w-3.5 text-cyan-glow"
                              aria-label="Read"
                            />
                          )}
                          {msg.status === "failed" && (
                            <AlertCircle
                              className="h-3 w-3 text-dark-error"
                              aria-label="Failed to send"
                            />
                          )}
                        </>
                      )}
                    </div>

                    {/* Floating Reactions Pill */}
                    {reactionEntries.length > 0 && !msg.deleted && (
                      <div
                        className={`mt-1.5 flex flex-wrap gap-1 ${
                          isMine ? "justify-end" : "justify-start"
                        }`}
                      >
                        {Array.from(new Set(reactionEntries.map(([, e]) => e))).map(emoji => {
                          const count = reactionEntries.filter(([, e]) => e === emoji).length;
                          const mine = msg.reactions?.[user.uid] === emoji;
                          return (
                            <button
                              key={emoji}
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                void handleReaction(msg, emoji);
                              }}
                              className={`tabular-nums inline-flex cursor-pointer items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[11px] backdrop-blur-md transition ${
                                mine
                                  ? "border-cyan-glow/60 bg-cyan-glow/20 text-white"
                                  : "border-white/15 bg-obsidian-base/70 text-heading-ink hover:bg-white/15"
                              }`}
                            >
                              <span>{emoji}</span>
                              {count > 1 && <span className="text-[10px]">{count}</span>}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Quick Hover / Tap Actions */}
                  {!msg.deleted && msg.status !== "failed" && (
                    <div className="flex shrink-0 items-center gap-0.5 opacity-90 transition sm:opacity-0 sm:group-hover:opacity-100">
                      <button
                        type="button"
                        aria-label="React to message"
                        onClick={e => {
                          e.stopPropagation();
                          setActivePickerMsgId(prev => (prev === msg.id ? null : msg.id));
                        }}
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-label-slate transition hover:bg-white/10 hover:text-heading-ink"
                      >
                        <SmilePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label="Reply to message"
                        onClick={e => {
                          e.stopPropagation();
                          setReplyTarget({
                            msgId: msg.id,
                            senderName: isMine ? "You" : connection.displayName,
                            text:
                              msg.type === "theatre_invite"
                                ? `Theatre Invite • ${msg.theatreCode}`
                                : msg.text,
                          });
                          inputRef.current?.focus();
                        }}
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-label-slate transition hover:bg-white/10 hover:text-heading-ink"
                      >
                        <Reply className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      {isMine && msg.status !== "pending" && (
                        <button
                          type="button"
                          aria-label="Unsend message"
                          onClick={e => {
                            e.stopPropagation();
                            void unsendMessage({
                              currentUid: user.uid,
                              peerUid: connection.peerUid,
                              chatId: connection.chatId,
                              msgId: msg.id,
                              isLatest: msg.id === latestMsgId,
                            });
                          }}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-label-slate transition hover:bg-dark-error/15 hover:text-dark-error"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Emoji Picker Popover */}
                {isPickerOpen && !msg.deleted && (
                  <div
                    onClick={e => e.stopPropagation()}
                    className="mt-1.5 flex items-center gap-1 rounded-full border border-white/15 bg-deep-slate/95 px-2 py-1 shadow-xl backdrop-blur-xl"
                  >
                    {QUICK_REACTIONS.map(emoji => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => void handleReaction(msg, emoji)}
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-sm transition hover:scale-115 hover:bg-white/10"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}

                {/* Failed Outbox Inline Retry / Discard */}
                {isMine && msg.status === "failed" && (
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-dark-error">
                    <span>{msg.errorMessage || "Failed to send"}</span>
                    <button
                      type="button"
                      onClick={() => void retryOutboxMessage(user.uid, msg.id)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/15 bg-white/[0.08] px-2 py-0.5 font-medium text-heading-ink hover:bg-white/[0.15]"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void discardOutboxMessage(msg.id)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-dark-error/30 bg-dark-error/10 px-2 py-0.5 font-medium text-dark-error hover:bg-dark-error/20"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                      <span>Discard</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Quoted Reply Banner */}
      {replyTarget && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/[0.08] bg-deep-slate/80 px-3.5 py-2 backdrop-blur-xl">
          <div className="min-w-0 border-l-2 border-cyan-glow pl-2.5">
            <p className="text-[11px] font-semibold text-cyan-glow">
              Replying to {replyTarget.senderName}
            </p>
            <p className="truncate text-xs text-label-slate">{replyTarget.text}</p>
          </div>
          <button
            type="button"
            aria-label="Cancel reply"
            onClick={() => setReplyTarget(null)}
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-label-slate hover:bg-white/10 hover:text-heading-ink"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Offline-Resilient Composer */}
      <form
        onSubmit={handleSend}
        style={keyboardOffset > 0 ? { paddingBottom: `${keyboardOffset}px` } : undefined}
        className="flex shrink-0 items-center gap-2 border-t border-white/[0.08] bg-obsidian-base/60 p-3 backdrop-blur-xl"
      >
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          placeholder={
            isOnline
              ? `Message ${connection.displayName}...`
              : "Offline — message will queue locally..."
          }
          className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 text-sm text-heading-ink placeholder:text-label-slate/70 focus:border-indigo-glow focus:outline-none focus:ring-2 focus:ring-indigo-glow/25"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Send message"
          className="flex h-[44px] w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl bg-light-primary text-white shadow-[0_0_16px_rgba(70,72,212,0.4)] transition hover:bg-indigo-glow disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
