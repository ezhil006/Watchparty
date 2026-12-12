// Framework-free canvas animation: particles spawn on a rotating 3D sphere,
// fade in, drift away randomly, then fade out using recycled linked lists.
import type { ParticleSphereParams } from "./defaultParams";

const TWO_PI = Math.PI * 2;
const SPHERE_RADIUS = 150;
const MAX_ACCEL = 0.1;
const START_VELOCITY = 0.001;

const random = Math.random;
const randomSigned = () => 2 * random() - 1;

interface ParticleList {
  first: Particle | null;
}

function unlink(p: Particle, list: ParticleList) {
  if (list.first === p) {
    list.first = p.next;
    if (p.next) p.next.prev = null;
  } else if (p.prev) {
    p.prev.next = p.next;
    if (p.next) p.next.prev = p.prev;
  }
}

function pushFront(p: Particle, list: ParticleList) {
  p.next = list.first;
  if (list.first) list.first.prev = p;
  list.first = p;
  p.prev = null;
}

class Particle {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  projX = 0;
  projY = 0;
  radius = 0;
  rotX = 0;
  rotZ = 0;
  alpha = 0;
  framesAlive = 0;
  dead = false;
  growDuration = 0;
  waitDuration = 0;
  shrinkDuration = 0;
  prev: Particle | null = null;
  next: Particle | null = null;

  init(params: ParticleSphereParams) {
    const angle = random() * TWO_PI;
    const force = Math.acos(randomSigned());
    this.alpha = 0;
    this.dead = false;
    this.framesAlive = 0;
    this.x = SPHERE_RADIUS * Math.sin(force) * Math.cos(angle);
    this.y = SPHERE_RADIUS * Math.sin(force) * Math.sin(angle);
    this.z = SPHERE_RADIUS * Math.cos(force);
    this.vx = START_VELOCITY * this.x;
    this.vy = START_VELOCITY * this.y;
    this.vz = START_VELOCITY * this.z;
    this.growDuration = params.growDuration + randomSigned() * (params.growDuration / 4);
    this.waitDuration = params.waitDuration + randomSigned() * (params.waitDuration / 4);
    this.shrinkDuration = params.shrinkDuration + randomSigned() * (params.shrinkDuration / 4);
  }

  update(view: { sin: number; cos: number; centerX: number; centerY: number }, params: ParticleSphereParams) {
    const grow = this.growDuration;
    const wait = this.waitDuration;
    const shrink = this.shrinkDuration;

    if (this.framesAlive > grow + wait) {
      this.vx += MAX_ACCEL * randomSigned();
      this.vy += MAX_ACCEL * randomSigned();
      this.vz += MAX_ACCEL * randomSigned();
      this.x += this.vx;
      this.y += this.vy;
      this.z += this.vz;
    }

    this.rotX = view.cos * this.x + view.sin * this.z;
    this.rotZ = -view.sin * this.x + view.cos * this.z;
    this.radius = Math.max(0.01, params.perspective / (params.perspective - this.rotZ));
    this.projX = this.rotX * this.radius + view.centerX;
    this.projY = this.y * this.radius + view.centerY;

    this.framesAlive += 1;

    if (this.framesAlive < grow) {
      this.alpha = this.framesAlive / grow;
    } else if (this.framesAlive < grow + wait) {
      this.alpha = 1;
    } else if (this.framesAlive < grow + wait + shrink) {
      this.alpha = (grow + wait + shrink - this.framesAlive) / shrink;
    } else {
      this.dead = true;
    }

    this.alpha *= Math.min(1, Math.max(0.5, this.rotZ / SPHERE_RADIUS));
    this.alpha = Math.min(1, Math.max(0, this.alpha));

    return this.dead;
  }
}

export function createParticleSphere(canvas: HTMLCanvasElement, params: ParticleSphereParams) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return { destroy() {} };

  const reduceMotion =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const render: ParticleList = { first: null };
  const buffer: ParticleList = { first: null };
  const view = { sin: 0, cos: 1, centerX: 0, centerY: 0 };

  let width = 0;
  let height = 0;
  let angle = 0;
  let frameId = 0;
  let running = true;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, Math.floor(rect.width || window.innerWidth));
    height = Math.max(1, Math.floor(rect.height || window.innerHeight));
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    view.centerX = width / 2;
    view.centerY = height / 2;
  }

  function draw() {
    ctx!.fillStyle = params.background;
    ctx!.fillRect(0, 0, width, height);

    const [r, g, b] = params.color.map(Math.round);
    const prefix = `rgba(${r},${g},${b},`;

    for (let p = render.first; p; p = p.next) {
      ctx!.fillStyle = prefix + p.alpha.toFixed(4) + ")";
      ctx!.beginPath();
      ctx!.arc(p.projX, p.projY, p.radius, 0, TWO_PI, false);
      ctx!.closePath();
      ctx!.fill();
    }
  }

  function step() {
    angle = (angle + TWO_PI / params.framesToRotate) % TWO_PI;
    view.sin = Math.sin(angle);
    view.cos = Math.cos(angle);

    for (let i = 0; i < params.newParticlesPerFrame; i++) {
      let p = buffer.first;
      if (p) unlink(p, buffer);
      else p = new Particle();
      pushFront(p, render);
      p.init(params);
    }

    let p = render.first;
    while (p) {
      const next = p.next;
      if (p.update(view, params)) {
        unlink(p, render);
        pushFront(p, buffer);
      }
      p = next;
    }

    draw();
  }

  function frame() {
    if (!running) return;
    if (document.visibilityState === "visible") {
      step();
    }
    frameId = requestAnimationFrame(frame);
  }

  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
  if (observer) observer.observe(canvas);
  window.addEventListener("resize", resize);

  resize();
  if (reduceMotion) {
    // Render a single calm static sphere snapshot when reduced motion is enabled
    for (let i = 0; i < 60; i++) step();
  } else {
    frame();
  }

  return {
    destroy() {
      running = false;
      cancelAnimationFrame(frameId);
      observer?.disconnect();
      window.removeEventListener("resize", resize);
    },
  };
}
