import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Film, Sparkles } from "lucide-react";
import { DancingSpinner } from "@/components/ui/DancingSpinner";

interface TheatreCardProps {
  initialJoinCode?: string;
  isConnecting?: boolean;
  errorMessage?: string;
  onClearError?: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => boolean;
}

export default function TheatreCard({
  initialJoinCode = "",
  isConnecting = false,
  errorMessage,
  onClearError,
  onCreateRoom,
  onJoinRoom,
}: TheatreCardProps) {
  const [mode, setMode] = useState<"launcher" | "select">(initialJoinCode ? "select" : "launcher");
  const [joinCode, setJoinCode] = useState(initialJoinCode);

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(initialJoinCode);
      setMode("select");
    }
  }, [initialJoinCode]);

  const handleJoinSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    onJoinRoom(joinCode);
  };

  return (
    <section
      aria-label="Theatre Launcher"
      style={{ transitionTimingFunction: "var(--ease-state-change)" }}
      className="relative overflow-hidden rounded-xl border border-white/[0.12] bg-white/[0.04] shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl transition-all duration-300"
    >
      {/* Top indigo specular hairline */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-glow/80 to-transparent"
      />

      {mode === "launcher" ? (
        <button
          id="openTheatreBtn"
          type="button"
          onClick={() => {
            onClearError?.();
            setMode("select");
          }}
          className="group flex w-full cursor-pointer items-center justify-between gap-4 p-5 text-left transition hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-glow md:p-7"
        >
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-indigo-glow/30 bg-light-primary/20 text-indigo-glow transition group-hover:scale-105 group-hover:border-indigo-glow/50">
              <Film className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-cyan-glow">
                <span>THEATRE</span>
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
              <h2 className="mt-1 font-display text-lg font-semibold text-heading-ink md:text-xl">
                Synchronized Local Screening
              </h2>
              <p className="mt-1 text-sm text-label-slate">
                Host a private 2-device room or enter a 6-character code. Zero video bytes ever leave your storage.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-heading-ink transition group-hover:bg-white/[0.14] md:inline-flex">
              Open Theatre
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-heading-ink transition group-hover:translate-x-0.5 group-hover:border-indigo-glow/50 group-hover:bg-light-primary/25">
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
        </button>
      ) : (
        <div className="p-5 md:p-7">
          <div className="mb-5 flex items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5">
            <button
              type="button"
              onClick={() => {
                onClearError?.();
                setMode("launcher");
              }}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3.5 py-1 text-xs font-medium text-heading-ink transition hover:bg-white/[0.1]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back</span>
            </button>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-cyan-glow">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>THEATRE</span>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 md:gap-5">
            {/* Create Room Card (Host) */}
            <div className="flex flex-col justify-between gap-4 rounded-xl border border-white/[0.1] bg-deep-slate/70 p-4 md:p-5">
              <div>
                <span className="inline-block rounded-md border border-indigo-glow/30 bg-indigo-glow/15 px-2 py-0.5 text-[11px] font-medium text-indigo-glow">
                  Host
                </span>
                <h3 className="mt-2.5 font-display text-base font-semibold text-heading-ink">
                  Create a Private Room
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-label-slate">
                  Generate a hardened 6-character code and invite one friend to sync playback.
                </p>
              </div>
              <button
                id="createBtn"
                type="button"
                disabled={isConnecting}
                onClick={onCreateRoom}
                className="min-h-[44px] w-full cursor-pointer rounded-xl bg-light-primary px-4 py-2.5 text-sm font-medium text-heading-ink shadow-[0_4px_20px_rgba(70,72,212,0.35)] transition hover:bg-indigo-glow active:translate-y-px disabled:opacity-50"
              >
                Start New Party
              </button>
            </div>

            {/* Join Room Form (Guest) */}
            <form
              onSubmit={handleJoinSubmit}
              className="flex flex-col justify-between gap-4 rounded-xl border border-white/[0.1] bg-deep-slate/70 p-4 md:p-5"
            >
              <div>
                <span className="inline-block rounded-md border border-cyan-glow/30 bg-cyan-glow/15 px-2 py-0.5 text-[11px] font-medium text-cyan-glow">
                  Guest
                </span>
                <h3 className="mt-2.5 font-display text-base font-semibold text-heading-ink">
                  Join Existing Room
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-label-slate">
                  Enter the 6-character room code shared by your host.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="codeIn"
                  type="text"
                  maxLength={6}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="K9X4M2"
                  aria-label="Room code"
                  value={joinCode}
                  onChange={e => {
                    onClearError?.();
                    setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
                  }}
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/[0.14] bg-obsidian-base/80 px-3 py-2 text-center font-mono text-base font-semibold uppercase tracking-[0.2em] text-heading-ink placeholder:text-label-slate/45 focus:border-cyan-glow/60 focus:outline-none focus:ring-2 focus:ring-cyan-glow/20"
                />
                <button
                  id="joinBtn"
                  type="submit"
                  disabled={isConnecting}
                  className="min-h-[44px] shrink-0 cursor-pointer rounded-xl border border-white/15 bg-white/[0.08] px-4 py-2 text-sm font-medium text-heading-ink transition hover:border-white/25 hover:bg-white/[0.14] active:translate-y-px disabled:opacity-50"
                >
                  <span className="md:hidden">Join</span>
                  <span className="hidden md:inline">Join Room</span>
                </button>
              </div>
            </form>
          </div>

          {isConnecting && (
            <div className="mt-4 flex justify-center">
              <DancingSpinner size="md" label="Connecting to theatre..." />
            </div>
          )}

          {errorMessage && (
            <p
              id="lobbyStatus"
              role="status"
              aria-live="polite"
              className="mt-4 rounded-lg border border-dark-error/35 bg-dark-error/10 px-3 py-2 text-xs font-medium text-dark-error"
            >
              {errorMessage}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
