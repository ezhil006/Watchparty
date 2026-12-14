import type React from "react";
import { Film, MessageCircle, User } from "lucide-react";

export type DashboardTab = "chats" | "theatre" | "profile";

interface BottomNavDockProps {
  activeTab: DashboardTab;
  unreadCount?: number;
  onSelectTab: (tab: DashboardTab) => void;
}

const TABS: Array<{ id: DashboardTab; label: string; icon: typeof MessageCircle }> = [
  { id: "chats", label: "Chats", icon: MessageCircle },
  { id: "theatre", label: "Theatre", icon: Film },
  { id: "profile", label: "Profile", icon: User },
];

export default function BottomNavDock({
  activeTab,
  unreadCount = 0,
  onSelectTab,
}: BottomNavDockProps) {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const idx = TABS.findIndex(t => t.id === activeTab);
    const delta = e.key === "ArrowRight" ? 1 : -1;
    const nextIdx = (idx + delta + TABS.length) % TABS.length;
    const nextTab = TABS[nextIdx].id;
    onSelectTab(nextTab);
    const btn = document.getElementById(`dock-tab-${nextTab}`);
    btn?.focus();
  };

  return (
    <nav
      aria-label="Primary dashboard navigation"
      className="fixed bottom-4 left-1/2 z-40 w-[min(92vw,420px)] -translate-x-1/2 pb-[env(safe-area-inset-bottom)]"
    >
      <div
        role="tablist"
        aria-orientation="horizontal"
        onKeyDown={handleKeyDown}
        className="grid grid-cols-3 gap-1 rounded-2xl border border-white/[0.14] bg-deep-slate/80 p-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.6)] backdrop-blur-2xl"
      >
        {TABS.map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const showBadge = tab.id === "chats" && unreadCount > 0;
          return (
            <button
              key={tab.id}
              id={`dock-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              onClick={() => onSelectTab(tab.id)}
              style={{ transitionTimingFunction: "var(--ease-dock-spring)" }}
              className={`relative flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-glow ${
                isActive
                  ? "border border-white/20 bg-white/[0.11] text-heading-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
                  : "border border-transparent text-label-slate hover:bg-white/[0.04] hover:text-heading-ink"
              }`}
            >
              <span className="relative inline-flex items-center">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {showBadge && (
                  <span
                    aria-label={`${unreadCount} unread messages`}
                    className="tabular-nums absolute -right-2 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-indigo-glow px-1 text-[10px] font-semibold leading-none text-white shadow-[0_0_8px_rgba(99,102,241,0.65)]"
                  >
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
