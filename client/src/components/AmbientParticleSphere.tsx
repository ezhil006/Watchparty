import { useEffect, useRef } from "react";

const FRAME_INTERVAL_MS = 33.3; // 30 fps throttle
const FOV = 2.6;
const ROTATE_Y_SPEED = 0.0045;
const ROTATE_X_SPEED = 0.0012;

interface SphereParticle {
  x: number;
  y: number;
  z: number;
  size: number;
  baseAlpha: number;
  rgb: string;
}

function createParticles(count: number): SphereParticle[] {
  const list: SphereParticle[] = [];
  for (let i = 0; i < count; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    const dustJitter = 0.84 + Math.random() * 0.32;

    const sinPhi = Math.sin(phi);
    const x = dustJitter * sinPhi * Math.cos(theta);
    const y = dustJitter * sinPhi * Math.sin(theta);
    const z = dustJitter * Math.cos(phi);

    // Blend between cool slate-white (226, 232, 240) and soft indigo (165, 180, 252)
    const mix = Math.random();
    const r = Math.round(226 + (165 - 226) * mix);
    const g = Math.round(232 + (180 - 232) * mix);
    const b = Math.round(240 + (252 - 240) * mix);

    list.push({
      x,
      y,
      z,
      size: 0.65 + Math.random() * 1.15,
      baseAlpha: 0.35 + Math.random() * 0.55,
      rgb: `${r},${g},${b}`,
    });
  }
  return list;
}

export default function AmbientParticleSphere() {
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
    let particles: SphereParticle[] = [];
    let angleX = 0.2;
    let angleY = 0;
    let rafId = 0;
    let lastFrameTime = 0;
    let running = true;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      canvas!.width = Math.floor(width * dpr);
      canvas!.height = Math.floor(height * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = width < 1000 ? 220 : 380;
      if (particles.length !== targetCount) {
        particles = createParticles(targetCount);
      }
      renderFrame();
    }

    function renderFrame() {
      // Obsidian base fill
      ctx!.fillStyle = "#07080B";
      ctx!.fillRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.48;
      const glowRadius = Math.min(width, height) * 0.36;

      // Centered radial core glow
      const glow = ctx!.createRadialGradient(cx, cy, 0, cx, cy, glowRadius);
      glow.addColorStop(0, "rgba(24, 30, 56, 0.24)");
      glow.addColorStop(0.55, "rgba(13, 17, 26, 0.12)");
      glow.addColorStop(1, "rgba(7, 8, 11, 0)");
      ctx!.fillStyle = glow;
      ctx!.fillRect(0, 0, width, height);

      const cosX = Math.cos(angleX);
      const sinX = Math.sin(angleX);
      const cosY = Math.cos(angleY);
      const sinY = Math.sin(angleY);
      const sphereRadiusPx = Math.min(width, height) * 0.28;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        // Rotate around X then Y
        const y1 = p.y * cosX - p.z * sinX;
        const z1 = p.y * sinX + p.z * cosX;
        const x2 = p.x * cosY + z1 * sinY;
        const z2 = -p.x * sinY + z1 * cosY;

        const scale = FOV / (FOV - z2);
        const px = cx + x2 * sphereRadiusPx * scale;
        const py = cy + y1 * sphereRadiusPx * scale;
        const radius = Math.max(0.55, p.size * scale * 0.85);

        // Depth-attenuated opacity (far particles dimmer, near particles brighter)
        const depthNorm = Math.min(1, Math.max(0, (z2 + 1.16) / 2.32));
        const alpha = Math.min(1, p.baseAlpha * (0.18 + 0.82 * depthNorm));

        ctx!.fillStyle = `rgba(${p.rgb},${alpha.toFixed(3)})`;
        ctx!.beginPath();
        ctx!.arc(px, py, radius, 0, Math.PI * 2);
        ctx!.fill();
      }
    }

    function tick(now: number) {
      if (!running) return;
      rafId = requestAnimationFrame(tick);

      if (document.hidden) return;
      if (now - lastFrameTime < FRAME_INTERVAL_MS) return;

      lastFrameTime = now;
      angleY += ROTATE_Y_SPEED;
      angleX += ROTATE_X_SPEED;
      renderFrame();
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
      id="ambient-particle-sphere"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 h-full w-full"
    />
  );
}
