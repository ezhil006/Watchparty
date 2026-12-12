import { useEffect, useState } from "react";
import { Download, LogOut, ShieldCheck, Smartphone } from "lucide-react";
import { updateUserDisplayName, type AppUser } from "@/lib/firebase";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface ProfileTabProps {
  user: AppUser;
  deferredInstallPrompt: BeforeInstallPromptEvent | null;
  onDisplayNameUpdated: (name: string) => void;
  onInstallPromptConsumed: () => void;
  onSignOut: () => Promise<void> | void;
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "WP";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function ProfileTab({
  user,
  deferredInstallPrompt,
  onDisplayNameUpdated,
  onInstallPromptConsumed,
  onSignOut,
}: ProfileTabProps) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    setDisplayName(user.displayName);
  }, [user.displayName]);

  useEffect(() => {
    const checkStandalone = () => {
      const mql = window.matchMedia && window.matchMedia("(display-mode: standalone)").matches;
      const iosStandalone = Boolean((window.navigator as any).standalone);
      setIsStandalone(mql || iosStandalone);
    };
    checkStandalone();
    const media = window.matchMedia?.("(display-mode: standalone)");
    media?.addEventListener?.("change", checkStandalone);
    return () => media?.removeEventListener?.("change", checkStandalone);
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(prev => (prev === msg ? "" : prev)), 2500);
  };

  const handleSaveName = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      showToast("Display name cannot be empty.");
      return;
    }
    setSaving(true);
    try {
      await updateUserDisplayName(trimmed);
      onDisplayNameUpdated(trimmed);
      showToast("Display name updated.");
    } catch (err: any) {
      showToast(err?.message || "Failed to update display name.");
    } finally {
      setSaving(false);
    }
  };

  const handleInstallPwa = async () => {
    if (!deferredInstallPrompt) {
      showToast("Use your browser's Share / Add to Home Screen menu to install.");
      return;
    }
    try {
      await deferredInstallPrompt.prompt();
      const result = await deferredInstallPrompt.userChoice;
      if (result.outcome === "accepted") {
        setIsStandalone(true);
        showToast("Watchparty installed!");
      }
      onInstallPromptConsumed();
    } catch {
      showToast("Install prompt dismissed.");
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-md grid-cols-1 gap-6 md:max-w-4xl md:grid-cols-2">
      {/* Firebase Identity Card */}
      <section className="relative overflow-hidden rounded-xl border border-white/[0.12] bg-white/[0.04] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-glow/70 to-transparent"
        />

        <div className="flex items-center gap-3.5">
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName}
              className="h-14 w-14 rounded-2xl border border-white/15 object-cover"
            />
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-indigo-glow/35 bg-light-primary/25 font-display text-lg font-bold text-heading-ink">
              {getInitials(user.displayName || user.email)}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate font-display text-lg font-semibold text-heading-ink">
                {user.displayName}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-glow/30 bg-indigo-glow/15 px-2 py-0.5 text-[11px] font-medium text-indigo-glow">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                <span>{user.provider}</span>
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-label-slate">{user.email}</p>
          </div>
        </div>

        <form onSubmit={handleSaveName} className="mt-5 space-y-2.5 border-t border-white/[0.08] pt-4">
          <label htmlFor="profile-display-name" className="block text-xs font-medium text-label-slate">
            Edit Display Name
          </label>
          <div className="flex items-center gap-2">
            <input
              id="profile-display-name"
              type="text"
              maxLength={40}
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              placeholder="Your name"
              className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-white/[0.14] bg-obsidian-base/80 px-3 py-2 text-sm text-heading-ink placeholder:text-label-slate/50 focus:border-indigo-glow/60 focus:outline-none focus:ring-2 focus:ring-indigo-glow/20"
            />
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] shrink-0 cursor-pointer rounded-xl bg-light-primary px-4 py-2 text-xs font-medium text-heading-ink transition hover:bg-indigo-glow disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save"}
            </button>
          </div>
        </form>

        {toast && (
          <p role="status" aria-live="polite" className="mt-3 text-xs text-success">
            {toast}
          </p>
        )}
      </section>

      {/* App Environment & Session Column */}
      <div className="flex flex-col gap-6">
        <section className="rounded-xl border border-white/[0.12] bg-white/[0.04] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-cyan-glow" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-heading-ink">
                App Environment
              </h2>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                isStandalone
                  ? "border-success/40 bg-success/15 text-success"
                  : "border-white/15 bg-white/[0.06] text-label-slate"
              }`}
            >
              {isStandalone ? "Standalone PWA Active" : "Browser Tab"}
            </span>
          </div>

          <p className="mt-2.5 text-xs leading-relaxed text-label-slate">
            {isStandalone
              ? "Running in standalone app mode with cached offline shell and Wake Lock support."
              : "Install Watchparty to your home screen for full-screen standalone playback and instant offline launch."}
          </p>

          {!isStandalone && (
            <button
              type="button"
              onClick={handleInstallPwa}
              className="mt-4 flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.08] px-4 py-2.5 text-sm font-medium text-heading-ink transition hover:border-cyan-glow/50 hover:bg-white/[0.14]"
            >
              <Download className="h-4 w-4 text-cyan-glow" aria-hidden="true" />
              <span>Install Watchparty App</span>
            </button>
          )}
        </section>

        <section className="rounded-xl border border-white/[0.12] bg-white/[0.04] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl">
          <h2 className="font-display text-base font-semibold text-heading-ink">Session</h2>
          <p className="mt-1 text-xs text-label-slate">
            Sign out of {user.email} on this device.
          </p>
          <button
            id="signOutBtn"
            type="button"
            onClick={onSignOut}
            className="mt-4 flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dark-error/35 bg-dark-error/10 px-4 py-2.5 text-sm font-medium text-dark-error transition hover:bg-dark-error/20"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </section>
      </div>
    </div>
  );
}
