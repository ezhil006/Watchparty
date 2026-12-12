import { useEffect, useRef } from "react";
import { createParticleSphere } from "@/engine/createParticleSphere";
import { createParams, type ParticleSphereParams } from "@/engine/defaultParams";

interface ParticleSphereProps {
  id?: string;
  className?: string;
  params?: Partial<ParticleSphereParams>;
}

export default function ParticleSphere({ id = "particle-sphere", className = "", params: overrides }: ParticleSphereProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const params = createParams(overrides);
    if (window.innerWidth < 1000 && !overrides?.newParticlesPerFrame) {
      params.newParticlesPerFrame = 5;
    }

    const sphere = createParticleSphere(canvas, params);
    return () => sphere.destroy();
  }, [overrides]);

  return <canvas ref={canvasRef} id={id} className={className} aria-hidden="true" />;
}
