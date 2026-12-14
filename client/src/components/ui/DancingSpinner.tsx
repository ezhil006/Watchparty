import React, { useEffect, useRef } from "react";

interface DancingSpinnerProps {
  /** Optional status caption displayed beneath the dancers */
  label?: string;
  /** Size preset: "sm" for inline/button states, "md" for cards, "lg" for full-screen auth/room gates */
  size?: "sm" | "md" | "lg";
  /** Wrap inside the frosted glass card container (default: true for md/lg, false for sm) */
  withGlassCard?: boolean;
  className?: string;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function DancingSpinner({
  label,
  size = "md",
  withGlassCard,
  className = "",
}: DancingSpinnerProps) {
  const lHeadRef = useRef<SVGCircleElement>(null);
  const lTorsoRef = useRef<SVGPathElement>(null);
  const lArmBackRef = useRef<SVGPathElement>(null);
  const lArmFrontRef = useRef<SVGPathElement>(null);
  const lLegBackRef = useRef<SVGPathElement>(null);
  const lLegFrontRef = useRef<SVGPathElement>(null);

  const rHeadRef = useRef<SVGCircleElement>(null);
  const rDressRef = useRef<SVGPathElement>(null);
  const rArmFrontRef = useRef<SVGPathElement>(null);
  const rArmBackRef = useRef<SVGPathElement>(null);
  const rLegBackRef = useRef<SVGPathElement>(null);
  const rLegFrontRef = useRef<SVGPathElement>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const renderPose = (phase: number) => {
      const s = Math.sin(phase);
      const c = Math.cos(phase);
      const bounce = Math.abs(Math.sin(phase)) * 4;

      const handX = 130 + s * 3;
      const handY = 82 - bounce * 0.9;

      // Leader (Left)
      const lShoulderX = 86 - s * 4;
      const lShoulderY = 63 - bounce;
      const lHipX = 76 - s * 3;
      const lHipY = 104 - bounce;

      lHeadRef.current?.setAttribute("cx", (96 - s * 4).toFixed(1));
      lHeadRef.current?.setAttribute("cy", (38 - bounce).toFixed(1));
      lTorsoRef.current?.setAttribute(
        "d",
        `M${(lShoulderX - 6).toFixed(1)} ${lShoulderY.toFixed(1)} L${(lShoulderX + 10).toFixed(1)} ${(lShoulderY + 3).toFixed(1)} L${(lHipX + 6).toFixed(1)} ${lHipY.toFixed(1)} L${(lHipX - 8).toFixed(1)} ${(lHipY - 3).toFixed(1)} Z`
      );

      lArmFrontRef.current?.setAttribute(
        "d",
        `M${(lShoulderX + 6).toFixed(1)} ${(lShoulderY + 4).toFixed(1)} Q${(lShoulderX + 24).toFixed(1)} ${(handY + 6).toFixed(1)} ${handX.toFixed(1)} ${handY.toFixed(1)}`
      );

      const lArmTipX = lerp(42, 46, (s + 1) * 0.5);
      const lArmTipY = lerp(82, 46, (s + 1) * 0.5) - bounce;
      lArmBackRef.current?.setAttribute(
        "d",
        `M${(lShoulderX - 4).toFixed(1)} ${(lShoulderY + 2).toFixed(1)} Q${(lShoulderX - 24).toFixed(1)} ${(lShoulderY - 4).toFixed(1)} ${lArmTipX.toFixed(1)} ${lArmTipY.toFixed(1)}`
      );

      const lKnee1X = 58 + s * 18;
      const lKnee1Y = 132 - Math.max(0, s) * 10;
      const lFoot1X = 44 + s * 36;
      const lFoot1Y = 152 - Math.max(0, s) * 4;
      lLegBackRef.current?.setAttribute(
        "d",
        `M${(lHipX - 3).toFixed(1)} ${lHipY.toFixed(1)} L${lKnee1X.toFixed(1)} ${lKnee1Y.toFixed(1)} L${lFoot1X.toFixed(1)} ${lFoot1Y.toFixed(1)}`
      );

      const lKnee2X = 88 - s * 12;
      const lKnee2Y = 132 - Math.max(0, -s) * 8;
      const lFoot2X = 82 - s * 20;
      const lFoot2Y = 160 - Math.max(0, -s) * 12;
      lLegFrontRef.current?.setAttribute(
        "d",
        `M${(lHipX + 4).toFixed(1)} ${lHipY.toFixed(1)} L${lKnee2X.toFixed(1)} ${lKnee2Y.toFixed(1)} L${lFoot2X.toFixed(1)} ${lFoot2Y.toFixed(1)}`
      );

      // Follower (Right)
      const rShoulderX = 176 + s * 3;
      const rShoulderY = 69 - bounce;
      const rHipX = 176 + s * 2;
      const rHipY = 114 - bounce;

      rHeadRef.current?.setAttribute("cx", (168 + s * 3).toFixed(1));
      rHeadRef.current?.setAttribute("cy", (45 - bounce).toFixed(1));

      rDressRef.current?.setAttribute(
        "d",
        `M${(rShoulderX - 8).toFixed(1)} ${rShoulderY.toFixed(1)} L${(rShoulderX + 8).toFixed(1)} ${(rShoulderY + 2).toFixed(1)} Q${(rHipX + 12).toFixed(1)} ${(rHipY - 12).toFixed(1)} ${(rHipX + 14).toFixed(1)} ${(rHipY + 8).toFixed(1)} L${(rHipX - 16).toFixed(1)} ${(rHipY + 4).toFixed(1)} Q${(rHipX - 10).toFixed(1)} ${(rHipY - 14).toFixed(1)} ${(rShoulderX - 8).toFixed(1)} ${rShoulderY.toFixed(1)} Z`
      );

      rArmFrontRef.current?.setAttribute(
        "d",
        `M${(rShoulderX - 6).toFixed(1)} ${(rShoulderY + 4).toFixed(1)} Q${(rShoulderX - 24).toFixed(1)} ${(handY + 6).toFixed(1)} ${handX.toFixed(1)} ${handY.toFixed(1)}`
      );

      const rArmTipX = lerp(212, 224, (c + 1) * 0.5);
      const rArmTipY = lerp(38, 66, (c + 1) * 0.5) - bounce;
      rArmBackRef.current?.setAttribute(
        "d",
        `M${(rShoulderX + 6).toFixed(1)} ${(rShoulderY + 2).toFixed(1)} Q${(rShoulderX + 24).toFixed(1)} ${(rShoulderY - 4).toFixed(1)} ${rArmTipX.toFixed(1)} ${rArmTipY.toFixed(1)}`
      );

      const rFoot1X = 150 - s * 12;
      const rFoot1Y = 160 - Math.max(0, s) * 10;
      rLegBackRef.current?.setAttribute(
        "d",
        `M${(rHipX - 5).toFixed(1)} ${rHipY.toFixed(1)} L${rFoot1X.toFixed(1)} ${rFoot1Y.toFixed(1)}`
      );

      const rKnee2X = 184 + s * 8;
      const rKnee2Y = 140 - Math.max(0, -s) * 8;
      const rFoot2X = 178 + s * 16;
      const rFoot2Y = 164 - Math.max(0, -s) * 14;
      rLegFrontRef.current?.setAttribute(
        "d",
        `M${(rHipX + 5).toFixed(1)} ${rHipY.toFixed(1)} L${rKnee2X.toFixed(1)} ${rKnee2Y.toFixed(1)} L${rFoot2X.toFixed(1)} ${rFoot2Y.toFixed(1)}`
      );
    };

    renderPose(0.5);
    if (prefersReduced) return;

    let frameId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      if (!document.hidden) {
        const elapsed = (now - start) / 1000;
        renderPose(elapsed * 4.4);
      }
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, []);

  const showCard = withGlassCard ?? size !== "sm";

  const svgDimensions =
    size === "sm"
      ? "w-7 h-5"
      : size === "lg"
        ? "w-64 h-48"
        : "w-48 h-36";

  const cardDimensions =
    size === "lg"
      ? "w-72 py-6 px-5"
      : "w-64 py-4 px-4";

  const svgElement = (
    <svg
      viewBox="0 0 260 200"
      className={`${svgDimensions} text-heading-ink shrink-0`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Left Dancer (Leader) */}
      <g>
        <circle ref={lHeadRef} cx="92" cy="40" r="14" fill="currentColor" />
        <path
          ref={lTorsoRef}
          d="M84 58 L100 62 L88 106 L70 100 Z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="10"
          strokeLinejoin="round"
        />
        <path
          ref={lArmBackRef}
          stroke="currentColor"
          strokeWidth="11"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          ref={lArmFrontRef}
          stroke="currentColor"
          strokeWidth="11"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          ref={lLegBackRef}
          stroke="currentColor"
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          ref={lLegFrontRef}
          stroke="currentColor"
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      {/* Right Dancer (Follower) */}
      <g>
        <circle ref={rHeadRef} cx="168" cy="46" r="13.5" fill="currentColor" />
        <path
          ref={rDressRef}
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="6"
          strokeLinejoin="round"
        />
        <path
          ref={rArmFrontRef}
          stroke="currentColor"
          strokeWidth="10.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          ref={rArmBackRef}
          stroke="currentColor"
          strokeWidth="10.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          ref={rLegBackRef}
          stroke="currentColor"
          strokeWidth="11.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          ref={rLegFrontRef}
          stroke="currentColor"
          strokeWidth="11.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );

  if (!showCard) {
    return (
      <span
        role="status"
        aria-label={label || "Loading"}
        className={`inline-flex items-center justify-center gap-2 ${className}`}
      >
        {svgElement}
        {label && <span className="text-xs text-label-slate">{label}</span>}
      </span>
    );
  }

  return (
    <div
      role="status"
      aria-label={label || "Loading"}
      className={`${cardDimensions} rounded-xl bg-white/[0.04] backdrop-blur-2xl border border-white/[0.10] shadow-[0_8px_32px_rgba(0,0,0,0.45)] flex flex-col items-center justify-center gap-2 ${className}`}
    >
      {svgElement}
      {label && (
        <p className="font-label text-label-sm text-label-slate text-center">
          {label}
        </p>
      )}
    </div>
  );
}
export default DancingSpinner;
