import TheatreCard from "@/components/dashboard/TheatreCard";

interface HomeTabProps {
  firstName: string;
  wsConnected: boolean;
  initialJoinCode?: string;
  errorMessage?: string;
  onClearError?: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => boolean;
}

export default function HomeTab({
  firstName,
  wsConnected,
  initialJoinCode,
  errorMessage,
  onClearError,
  onCreateRoom,
  onJoinRoom,
}: HomeTabProps) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 md:max-w-4xl">
      <header className="pt-2 md:pt-4">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 text-xs text-label-slate">
          <span
            className={`h-2 w-2 rounded-full ${wsConnected ? "bg-success shadow-[0_0_8px_rgba(52,211,153,0.75)]" : "bg-warning"}`}
          />
          <span>
            {wsConnected
              ? "Sync engine online • 2-device peer ready"
              : "Connecting to sync engine..."}
          </span>
        </div>

        <h1 className="mt-4 font-display text-[28px] font-bold leading-tight tracking-tight text-heading-ink md:text-[36px]">
          Welcome back, {firstName}
        </h1>
        <p className="mt-1.5 text-sm text-label-slate md:text-base">
          Enjoy your private theatre.
        </p>
      </header>

      <TheatreCard
        initialJoinCode={initialJoinCode}
        errorMessage={errorMessage}
        onClearError={onClearError}
        onCreateRoom={onCreateRoom}
        onJoinRoom={onJoinRoom}
      />
    </div>
  );
}
