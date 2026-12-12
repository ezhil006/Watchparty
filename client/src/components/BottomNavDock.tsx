import type React from "react";
import { Home, User, Users } from "lucide-react";

export type DashboardTab = "home" | "connections" | "profile";

interface BottomNavDockProps {
  activeTab: DashboardTab;
  onSelectTab: (tab: DashboardTab) => void;
}

const TABS: Array<{ id: DashboardTab; label: string; icon: typeof Home }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "connections", label: "Connections", icon: Users },
  { id: "profile", label: "Profile", icon: User },
];

export default function BottomNavDock({ activeTab, onSelectTab }: BottomNavDockProps) {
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
              className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-glow ${
                isActive
                  ? "border border-white/20 bg-white/[0.11] text-heading-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
                  : "border border-transparent text-label-slate hover:bg-white/[0.04] hover:text-heading-ink"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
