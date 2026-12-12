import { useEffect, useRef } from "react";

const FRAME_INTERVAL_MS = 1000 / 30; // 30 fps cap

export default function AmbientShaderBg() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let rafId = 0;
    let lastFrameTime = 0;
    let phase = 0;
    let running = true;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      canvas!.width = Math.floor(width * dpr);
      canvas!.height = Math.floor(height * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawFrame(phase);
    }

    function drawFrame(t: number) {
      // Base Obsidian backdrop
      ctx!.fillStyle = "#07080B";
      ctx!.fillRect(0, 0, width, height);

      // Subtle animated radial gradient orbs matching Stitch Obsidian + Indigo/Cyan palette
      const orb1X = width * (0.25 + Math.sin(t * 0.45) * 0.12);
      const orb1Y = height * (0.18 + Math.cos(t * 0.35) * 0.08);
      const orb1R = Math.max(width, height) * 0.62;
      const g1 = ctx!.createRadialGradient(orb1X, orb1Y, 0, orb1X, orb1Y, orb1R);
      g1.addColorStop(0, "rgba(99, 102, 241, 0.18)");
      g1.addColorStop(0.45, "rgba(24, 30, 56, 0.24)");
      g1.addColorStop(1, "rgba(7, 8, 11, 0)");
      ctx!.fillStyle = g1;
      ctx!.fillRect(0, 0, width, height);

      const orb2X = width * (0.78 + Math.cos(t * 0.38) * 0.12);
      const orb2Y = height * (0.76 + Math.sin(t * 0.42) * 0.1);
      const orb2R = Math.max(width, height) * 0.56;
      const g2 = ctx!.createRadialGradient(orb2X, orb2Y, 0, orb2X, orb2Y, orb2R);
      g2.addColorStop(0, "rgba(56, 189, 248, 0.13)");
      g2.addColorStop(0.5, "rgba(13, 17, 26, 0.22)");
      g2.addColorStop(1, "rgba(7, 8, 11, 0)");
      ctx!.fillStyle = g2;
      ctx!.fillRect(0, 0, width, height);
    }

    function tick(now: number) {
      if (!running) return;
      rafId = requestAnimationFrame(tick);

      if (document.hidden) return;
      if (now - lastFrameTime < FRAME_INTERVAL_MS) return;

      lastFrameTime = now;
      phase += 0.016;
      drawFrame(phase);
    }

    resize();
    window.addEventListener("resize", resize);

    if (!reduceMotion) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      id="ambient-shader-bg"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 h-full w-full"
    />
  );
}
