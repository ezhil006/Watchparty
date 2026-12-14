import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import AmbientParticleSphere from "@/components/AmbientParticleSphere";
import { Button } from "@/components/ui/button";
import { DancingSpinner } from "@/components/ui/DancingSpinner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface LoginPageProps {
  onEmailSignIn?: (email: string, password: string) => void | Promise<void>;
  onEmailSignUp?: (email: string, password: string) => void | Promise<void>;
  onGoogleSignIn?: () => void | Promise<void>;
  onAppleSignIn?: () => void | Promise<void>;
  notice?: string;
}

export function LoginPage({
  onEmailSignIn,
  onEmailSignUp,
  onGoogleSignIn,
  onAppleSignIn,
  notice,
}: LoginPageProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [federatedPending, setFederatedPending] = useState<"google" | "apple" | null>(null);

  const handleFederated = async (provider: "google" | "apple") => {
    const fn = provider === "google" ? onGoogleSignIn : onAppleSignIn;
    if (!fn) return;
    setFederatedPending(provider);
    try {
      await fn();
    } finally {
      setFederatedPending(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const handler = isSignUp ? onEmailSignUp || onEmailSignIn : onEmailSignIn;
    if (!handler) return;
    setIsSubmitting(true);
    try {
      await handler(email, password);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="relative isolate flex min-h-screen w-full items-center justify-center overflow-hidden px-4 py-12 text-zinc-100 selection:bg-white/20">
      <AmbientParticleSphere />
      {/* Subtle ambient light orbs behind the frosted glass card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-indigo-500/20 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 right-1/4 h-72 w-72 rounded-full bg-sky-500/15 blur-[120px]"
      />

      {/* Glassmorphic Container */}
      <section className="relative z-10 w-full max-w-[380px] rounded-2xl border border-white/15 bg-white/[0.04] p-8 shadow-[0_8px_32px_0_rgba(0,0,0,0.45)] backdrop-blur-xl">
        <header className="mb-6 text-center">
          <h1 className="text-xl font-semibold tracking-tight text-white">
            {isSignUp ? "Create an account" : "Welcome back"}
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            {isSignUp ? "Sign up to host or join a watch room" : "Sign in to join or host a watch room"}
          </p>
        </header>

        {/* Federated Sign-In Buttons */}
        <div className="flex flex-col gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting || federatedPending !== null}
            onClick={() => handleFederated("google")}
            className="h-10 w-full justify-center gap-2.5 rounded-lg border-white/15 bg-white/[0.05] text-sm font-medium text-zinc-100 hover:bg-white/[0.1] hover:text-white"
          >
            {federatedPending === "google" ? (
              <DancingSpinner size="sm" label="Connecting..." />
            ) : (
              <>
                <svg
                  aria-hidden="true"
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                >
                  <path
                    fill="currentColor"
                    d="M21.35 11.1H12v2.98h5.35c-.23 1.38-1.57 4.05-5.35 4.05-3.22 0-5.85-2.67-5.85-5.96s2.63-5.96 5.85-5.96c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.68 3.65 14.55 2.7 12 2.7 6.86 2.7 2.7 6.86 2.7 12s4.16 9.3 9.3 9.3c5.37 0 8.93-3.77 8.93-9.09 0-.61-.07-1.08-.18-1.11Z"
                  />
                </svg>
                Continue with Google
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting || federatedPending !== null}
            onClick={() => handleFederated("apple")}
            className="h-10 w-full justify-center gap-2.5 rounded-lg border-white/15 bg-white/[0.05] text-sm font-medium text-zinc-100 hover:bg-white/[0.1] hover:text-white"
          >
            {federatedPending === "apple" ? (
              <DancingSpinner size="sm" label="Connecting..." />
            ) : (
              <>
                <svg
                  aria-hidden="true"
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                >
                  <path
                    fill="currentColor"
                    d="M16.36 12.76c-.03-2.61 2.13-3.87 2.23-3.93-1.22-1.78-3.11-2.02-3.78-2.05-1.59-.16-3.13.95-3.94.95-.82 0-2.07-.93-3.41-.9-1.74.03-3.36 1.02-4.25 2.58-1.83 3.17-.47 7.86 1.3 10.43.87 1.26 1.9 2.67 3.26 2.62 1.31-.05 1.81-.84 3.39-.84 1.58 0 2.03.84 3.41.81 1.41-.02 2.3-1.27 3.16-2.54 1.01-1.47 1.42-2.9 1.44-2.97-.03-.01-2.78-1.07-2.81-4.16ZM13.78 5.1c.72-.88 1.21-2.1 1.08-3.32-1.04.04-2.31.69-3.05 1.57-.66.76-1.24 2.01-1.09 3.2 1.16.09 2.34-.58 3.06-1.45Z"
                  />
                </svg>
                Continue with Apple
              </>
            )}
          </Button>
        </div>

        {/* Sign-In Method Divider */}
        <div
          role="separator"
          aria-orientation="horizontal"
          className="my-6 flex items-center gap-3"
        >
          <span className="h-px flex-1 bg-white/12" />
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            or
          </span>
          <span className="h-px flex-1 bg-white/12" />
        </div>

        {/* Native Credential Sign-In Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label
              htmlFor="login-email"
              className="text-xs font-medium text-zinc-300"
            >
              Email
            </Label>
            <Input
              id="login-email"
              name="email"
              type="email"
              autoComplete="username"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-10 rounded-lg border-white/15 bg-white/[0.06] text-sm text-white placeholder:text-zinc-500 focus-visible:border-white/35 focus-visible:ring-white/20"
            />
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="login-password"
              className="text-xs font-medium text-zinc-300"
            >
              Password
            </Label>
            <div className="relative">
              <Input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-10 rounded-lg border-white/15 bg-white/[0.06] pr-10 text-sm text-white placeholder:text-zinc-500 focus-visible:border-white/35 focus-visible:ring-white/20"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-zinc-400 transition-colors hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 rounded-r-lg"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {notice && (
            <p role="status" aria-live="polite" className="text-xs text-amber-300">
              {notice}
            </p>
          )}

          <Button
            type="submit"
            disabled={isSubmitting || federatedPending !== null}
            className="mt-2 h-10 w-full rounded-lg bg-white text-sm font-medium text-zinc-950 shadow-sm transition-colors hover:bg-zinc-200"
          >
            {isSubmitting ? (
              <DancingSpinner
                size="sm"
                className="[&_svg]:text-zinc-950"
              />
            ) : isSignUp ? (
              "Create account"
            ) : (
              "Sign in"
            )}
          </Button>
        </form>

        {onEmailSignUp && (
          <p className="mt-4 text-center text-xs text-zinc-400">
            {isSignUp ? "Already have an account?" : "Need an account?"}{" "}
            <button
              type="button"
              onClick={() => setIsSignUp(prev => !prev)}
              className="cursor-pointer font-medium text-zinc-200 underline-offset-4 hover:text-white hover:underline"
            >
              {isSignUp ? "Sign in" : "Create one"}
            </button>
          </p>
        )}
      </section>
    </main>
  );
}

export default LoginPage;
