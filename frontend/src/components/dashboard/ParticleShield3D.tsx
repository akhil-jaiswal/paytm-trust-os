import { useEffect, useRef } from 'react';
import type * as ThreeTypes from 'three';
import { useMotionSettings } from '../../context/motionState';

interface ShieldVertex {
  sx: number;
  sy: number;
  sz: number;
  tx: number;
  ty: number;
  tz: number;
  size: number;
  hue: 'cyan' | 'electric' | 'ice';
  phase: number;
}

function buildShieldGeometryData(count: number): ShieldVertex[] {
  const vertices: ShieldVertex[] = [];
  let seed = 42197;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const sampleShieldPerimeter = (u: number): [number, number] => {
    if (u < 0.25) {
      const t = u / 0.25;
      return [t * 0.94, 0.96 - t * 0.22];
    }
    if (u < 0.5) {
      const t = (u - 0.25) / 0.25;
      const x = 0.94 * (1 - t * 0.08 * t);
      const y = 0.74 - t * 0.78;
      return [x, y];
    }
    if (u < 0.75) {
      const t = (u - 0.5) / 0.25;
      const x = 0.86 * (1 - t);
      const y = -0.04 - Math.pow(t, 0.85) * 1.06;
      return [x, y];
    }
    const t = (u - 0.75) / 0.25;
    return [0, -1.1 + t * 2.06];
  };

  const checkSegments: [[number, number], [number, number]][] = [
    [
      [-0.33, -0.02],
      [-0.08, -0.28],
    ],
    [
      [-0.08, -0.28],
      [0.37, 0.24],
    ],
  ];

  for (let i = 0; i < count; i++) {
    const r = i / count;
    let tx: number;
    let ty: number;
    let tz: number;
    let hue: ShieldVertex['hue'];
    let size: number;

    if (r < 0.44) {
      const side = i % 2 === 0 ? 1 : -1;
      const u = (i / (count * 0.44)) * 0.75;
      const [px, py] = sampleShieldPerimeter(u);
      const tier = r < 0.22 ? 1.0 : r < 0.34 ? 0.88 : 0.76;
      tx = px * side * tier + (rand() - 0.5) * 0.025;
      ty = py * tier + (rand() - 0.5) * 0.025;
      tz = (r < 0.22 ? 0.14 : r < 0.34 ? 0.02 : -0.1) + (rand() - 0.5) * 0.08;
      hue = r < 0.24 ? 'cyan' : 'electric';
      size = r < 0.22 ? 2.4 : 1.75;
    } else if (r < 0.58) {
      const seg = checkSegments[i % 2];
      const t = rand();
      tx = seg[0][0] + (seg[1][0] - seg[0][0]) * t + (rand() - 0.5) * 0.045;
      ty = seg[0][1] + (seg[1][1] - seg[0][1]) * t + (rand() - 0.5) * 0.045;
      tz = 0.29 + (rand() - 0.5) * 0.05;
      hue = 'ice';
      size = 2.55;
    } else {
      const side = rand() > 0.5 ? 1 : -1;
      const u = rand() * 0.75;
      const [px, py] = sampleShieldPerimeter(u);
      const radial = 0.2 + rand() * 0.72;
      tx = px * side * radial + (rand() - 0.5) * 0.06;
      ty = py * radial + (rand() - 0.5) * 0.06;
      const shell = rand() > 0.45 ? 1 : -1;
      tz = Math.cos(radial * 1.15) * 0.26 * shell + (rand() - 0.5) * 0.05;
      hue = rand() > 0.45 ? 'electric' : 'cyan';
      size = 1.25 + rand() * 0.9;
    }

    const angle = rand() * Math.PI * 2;
    const elev = (rand() - 0.5) * Math.PI;
    const dist = 1.85 + rand() * 2.05;
    const sx = Math.cos(angle) * Math.cos(elev) * dist;
    const sy = Math.sin(elev) * dist;
    const sz = Math.sin(angle) * Math.cos(elev) * dist;

    vertices.push({ sx, sy, sz, tx, ty, tz, size, hue, phase: rand() * Math.PI * 2 });
  }
  return vertices;
}

function createGlowSpriteTexture(THREE: typeof ThreeTypes): ThreeTypes.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.7, 'rgba(0,186,242,0.28)');
    grad.addColorStop(1, 'rgba(0,186,242,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function supportsWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probe = document.createElement('canvas');
    return Boolean(probe.getContext('webgl2') || probe.getContext('webgl'));
  } catch {
    return false;
  }
}

interface ParticleShield3DProps {
  inView: boolean;
  visitKey: number;
}

export function ParticleShield3D({ inView, visitKey }: ParticleShield3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const { effectivelyPaused } = useMotionSettings();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isCompact = window.innerWidth < 768;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const mount2DFallback = () => {
      const canvas = document.createElement('canvas');
      canvas.className = 'relative h-full w-full block';
      canvas.setAttribute('aria-label', 'Interactive 3D particle Trust OS shield');
      container.innerHTML = '';
      container.appendChild(canvas);
      const ctx = canvas.getContext('2d');
      if (!ctx) return () => {};

      const count = isCompact ? 780 : 1550;
      const particles = buildShieldGeometryData(count);

      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        canvas.width = Math.max(1, Math.floor((rect.width || 500) * dpr));
        canvas.height = Math.max(1, Math.floor((rect.height || 420) * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      resize();
      window.addEventListener('resize', resize);

      const handlePointer = (e: PointerEvent) => {
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        pointerRef.current.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        pointerRef.current.y = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      };
      window.addEventListener('pointermove', handlePointer, { passive: true });

      const renderScene = (assembly: number, rotY: number, rotX: number, timeSec: number) => {
        const width = canvas.clientWidth || 500;
        const height = canvas.clientHeight || 420;
        ctx.clearRect(0, 0, width, height);

        const scale = Math.min(width, height) * 0.34;
        const cx = width * 0.5;
        const cy = height * 0.5;
        const cosY = Math.cos(rotY);
        const sinY = Math.sin(rotY);
        const cosX = Math.cos(rotX);
        const sinX = Math.sin(rotX);
        const fov = 3.6;

        for (const p of particles) {
          const drift =
            assembly > 0.92 && !effectivelyPaused ? Math.sin(timeSec * 1.7 + p.phase) * 0.015 : 0;
          const bx = p.sx + (p.tx - p.sx) * assembly + drift;
          const by = -(p.sy + (p.ty - p.sy) * assembly + drift * 0.6);
          const bz = p.sz + (p.tz - p.sz) * assembly;

          const x1 = bx * cosY - bz * sinY;
          const z1 = bz * cosY + bx * sinY;
          const y2 = by * cosX - z1 * sinX;
          const z2 = z1 * cosX + by * sinX;

          const depth = fov / (fov - z2 * 0.85);
          const px = cx + x1 * scale * depth;
          const py = cy + y2 * scale * depth;
          const radius = Math.max(0.7, p.size * depth * (0.65 + assembly * 0.4));
          const alpha = Math.min(0.95, Math.max(0.12, (0.28 + assembly * 0.62) * (0.6 + z2 * 0.35)));

          if (p.hue === 'ice') ctx.fillStyle = `rgba(247, 250, 252, ${alpha})`;
          else if (p.hue === 'cyan') ctx.fillStyle = `rgba(0, 186, 242, ${alpha})`;
          else ctx.fillStyle = `rgba(7, 159, 242, ${alpha * 0.88})`;

          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      };

      let animId = 0;
      if (effectivelyPaused) {
        renderScene(1, 0.16, 0.04, 0);
      } else if (!inView) {
        renderScene(0, 0, 0, 0);
      } else {
        const startTime = performance.now();
        const tick = (now: number) => {
          const elapsedSec = (now - startTime) / 1000;
          const rawT = Math.min(1, elapsedSec / 1.45);
          const assembly = 1 - Math.pow(1 - rawT, 3);
          const autoRotY = Math.sin(elapsedSec * 0.55) * 0.26;
          renderScene(
            assembly,
            autoRotY + pointerRef.current.x * 0.24,
            -pointerRef.current.y * 0.14,
            elapsedSec,
          );
          animId = window.requestAnimationFrame(tick);
        };
        animId = window.requestAnimationFrame(tick);
      }

      return () => {
        if (animId) window.cancelAnimationFrame(animId);
        window.removeEventListener('resize', resize);
        window.removeEventListener('pointermove', handlePointer);
        if (canvas.parentNode === container) container.removeChild(canvas);
      };
    };

    if (!supportsWebGL()) {
      return mount2DFallback();
    }

    let disposed = false;
    let cleanupWebGL: (() => void) | null = null;
    let fallbackCleanup: (() => void) | null = null;

    import('three')
      .then((THREE) => {
        if (disposed) return;

        let renderer: ThreeTypes.WebGLRenderer;
        try {
          renderer = new THREE.WebGLRenderer({
            antialias: !isCompact,
            alpha: true,
            powerPreference: 'high-performance',
          });
        } catch {
          fallbackCleanup = mount2DFallback();
          return;
        }

        const count = isCompact ? 950 : 2100;
        const vertices = buildShieldGeometryData(count);

        renderer.setPixelRatio(dpr);
        renderer.setClearColor(0x000000, 0);

        const width = container.clientWidth || 520;
        const height = container.clientHeight || 420;
        renderer.setSize(width, height, false);
        renderer.domElement.className = 'h-full w-full block';
        renderer.domElement.setAttribute('aria-label', 'Three.js 3D Particle Trust OS Shield');
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(42, width / Math.max(height, 1), 0.1, 30);
        camera.position.set(0, 0, 4.15);

        const shieldGroup = new THREE.Group();
        scene.add(shieldGroup);

        const positions = new Float32Array(count * 3);
        const colors = new Float32Array(count * 3);
        const cCyan = new THREE.Color('#00BAF2');
        const cElectric = new THREE.Color('#079FF2');
        const cIce = new THREE.Color('#F7FAFC');

        for (let i = 0; i < count; i++) {
          const v = vertices[i];
          positions[i * 3] = v.sx;
          positions[i * 3 + 1] = v.sy;
          positions[i * 3 + 2] = v.sz;
          const col = v.hue === 'ice' ? cIce : v.hue === 'cyan' ? cCyan : cElectric;
          colors[i * 3] = col.r;
          colors[i * 3 + 1] = col.g;
          colors[i * 3 + 2] = col.b;
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

        const spriteTexture = createGlowSpriteTexture(THREE);
        const material = new THREE.PointsMaterial({
          size: isCompact ? 0.082 : 0.068,
          map: spriteTexture,
          vertexColors: true,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          sizeAttenuation: true,
        });

        const points = new THREE.Points(geometry, material);
        shieldGroup.add(points);

        const ringGeo = new THREE.RingGeometry(1.38, 1.4, 72);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x00baf2,
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
        });
        const haloRing = new THREE.Mesh(ringGeo, ringMat);
        haloRing.rotation.x = Math.PI * 0.42;
        haloRing.rotation.y = -0.18;
        shieldGroup.add(haloRing);

        const handleResize = () => {
          const w = container.clientWidth || 520;
          const h = container.clientHeight || 420;
          camera.aspect = w / Math.max(h, 1);
          camera.updateProjectionMatrix();
          renderer.setSize(w, h, false);
        };
        window.addEventListener('resize', handleResize);

        const handlePointer = (e: PointerEvent) => {
          const rect = container.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          pointerRef.current.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          pointerRef.current.y = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
        };
        window.addEventListener('pointermove', handlePointer, { passive: true });

        const renderFrame = (assembly: number, rotY: number, rotX: number, timeSec: number) => {
          const attr = geometry.getAttribute('position') as ThreeTypes.BufferAttribute;
          for (let i = 0; i < count; i++) {
            const v = vertices[i];
            const drift =
              assembly > 0.9 && !effectivelyPaused ? Math.sin(timeSec * 1.6 + v.phase) * 0.015 : 0;
            attr.setXYZ(
              i,
              v.sx + (v.tx - v.sx) * assembly + drift,
              v.sy + (v.ty - v.sy) * assembly + drift * 0.6,
              v.sz + (v.tz - v.sz) * assembly,
            );
          }
          attr.needsUpdate = true;
          shieldGroup.rotation.y = rotY;
          shieldGroup.rotation.x = rotX;
          haloRing.rotation.z = timeSec * 0.25;
          ringMat.opacity = 0.08 + assembly * 0.16;
          renderer.render(scene, camera);
        };

        let animId = 0;
        if (effectivelyPaused) {
          renderFrame(1, 0.2, 0.05, 0);
        } else if (!inView) {
          renderFrame(0, 0, 0, 0);
        } else {
          const startTime = performance.now();
          const tick = (now: number) => {
            const elapsed = (now - startTime) / 1000;
            const rawT = Math.min(1, elapsed / 1.45);
            const assembly = 1 - Math.pow(1 - rawT, 3);
            const autoRotY = Math.sin(elapsed * 0.55) * 0.28;
            renderFrame(
              assembly,
              autoRotY + pointerRef.current.x * 0.28,
              -pointerRef.current.y * 0.16,
              elapsed,
            );
            animId = window.requestAnimationFrame(tick);
          };
          animId = window.requestAnimationFrame(tick);
        }

        cleanupWebGL = () => {
          if (animId) window.cancelAnimationFrame(animId);
          window.removeEventListener('resize', handleResize);
          window.removeEventListener('pointermove', handlePointer);
          geometry.dispose();
          material.dispose();
          spriteTexture.dispose();
          ringGeo.dispose();
          ringMat.dispose();
          renderer.dispose();
          if (renderer.domElement.parentNode === container) {
            container.removeChild(renderer.domElement);
          }
        };
      })
      .catch(() => {
        if (!disposed) {
          fallbackCleanup = mount2DFallback();
        }
      });

    return () => {
      disposed = true;
      cleanupWebGL?.();
      fallbackCleanup?.();
    };
  }, [inView, visitKey, effectivelyPaused]);

  return (
    <div className="relative h-[340px] w-full sm:h-[420px]">
      <div className="pointer-events-none absolute inset-0 rounded-full bg-[#00BAF2]/10 blur-[90px]" />
      <div ref={containerRef} className="relative h-full w-full" />
    </div>
  );
}
