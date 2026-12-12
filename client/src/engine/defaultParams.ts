export interface ParticleSphereParams {
  framesToRotate: number;
  perspective: number;
  newParticlesPerFrame: number;
  growDuration: number;
  waitDuration: number;
  shrinkDuration: number;
  color: [number, number, number];
  background: string;
}

export const DEFAULT_PARAMS: ParticleSphereParams = {
  framesToRotate: 2000,
  perspective: 250,
  newParticlesPerFrame: 10,
  growDuration: 200,
  waitDuration: 50,
  shrinkDuration: 250,
  color: [34, 211, 238], // SyncWatch cyan (#22d3ee)
  background: "#0b0d12",
};

export function createParams(overrides: Partial<ParticleSphereParams> = {}): ParticleSphereParams {
  return {
    ...DEFAULT_PARAMS,
    ...overrides,
    color: overrides.color ? [...overrides.color] : [...DEFAULT_PARAMS.color],
  };
}
