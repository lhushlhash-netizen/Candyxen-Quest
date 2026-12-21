"use client";

import React, { useEffect, useRef } from "react";

interface AlabasterSculpture3DProps {
  className?: string;
  interactive?: boolean;
  label?: string;
  variant?: "stage" | "ambient";
  onPulse?: () => void;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

// Outer translucent architectural faceted monolith
const MONOLITH_VERTICES: Vec3[] = [
  { x: 0, y: -1.36, z: 0 }, // 0: North apex
  { x: 0, y: 1.36, z: 0 }, // 1: South apex
  { x: 0.78, y: -0.5, z: 0.32 }, // 2
  { x: 0.32, y: -0.5, z: -0.78 }, // 3
  { x: -0.78, y: -0.5, z: -0.32 }, // 4
  { x: -0.32, y: -0.5, z: 0.78 }, // 5
  { x: 0.96, y: 0.0, z: -0.39 }, // 6
  { x: -0.39, y: 0.0, z: -0.96 }, // 7
  { x: -0.96, y: 0.0, z: 0.39 }, // 8
  { x: 0.39, y: 0.0, z: 0.96 }, // 9
  { x: 0.7, y: 0.54, z: 0.29 }, // 10
  { x: 0.29, y: 0.54, z: -0.7 }, // 11
  { x: -0.7, y: 0.54, z: -0.29 }, // 12
  { x: -0.29, y: 0.54, z: 0.7 }, // 13
];

const MONOLITH_FACES: [number, number, number][] = [
  [0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 2],
  [2, 6, 3], [3, 7, 4], [4, 8, 5], [5, 9, 2],
  [2, 9, 6], [3, 6, 7], [4, 7, 8], [5, 8, 9],
  [6, 10, 11], [6, 11, 7], [7, 11, 12], [7, 12, 8],
  [8, 12, 13], [8, 13, 9], [9, 13, 10], [9, 10, 6],
  [1, 11, 10], [1, 12, 11], [1, 13, 12], [1, 10, 13],
];

// Counter-rotating precision inner octahedron core
const CORE_VERTICES: Vec3[] = [
  { x: 0, y: -0.58, z: 0 },
  { x: 0, y: 0.58, z: 0 },
  { x: 0.44, y: 0, z: 0 },
  { x: 0, y: 0, z: -0.44 },
  { x: -0.44, y: 0, z: 0 },
  { x: 0, y: 0, z: 0.44 },
];

const CORE_FACES: [number, number, number][] = [
  [0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 2],
  [1, 3, 2], [1, 4, 3], [1, 5, 4], [1, 2, 5],
];

// Orbiting delicate micro-nodes (18 deterministic points)
const MICRO_NODES = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * Math.PI * 2;
  const radius = 1.54 + (i % 3) * 0.22;
  const elev = Math.sin(i * 1.9) * 0.65;
  return { angle, radius, elev, size: i % 4 === 0 ? 2.0 : 1.3 };
});

function rotatePoint(p: Vec3, yaw: number, pitch: number, roll = 0): Vec3 {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);

  const x1 = p.x * cy - p.z * sy;
  const z1 = p.x * sy + p.z * cy;
  const y1 = p.y;

  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;
  const x2 = x1;

  return {
    x: x2 * cr - y2 * sr,
    y: x2 * sr + y2 * cr,
    z: z2,
  };
}

function mixRgb(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number,
  alpha = 1
): string {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * k);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * k);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * k);
  return alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})` : `rgb(${r}, ${g}, ${b})`;
}

export function AlabasterSculpture3D({
  className = "",
  interactive = true,
  label = "CandyXen 3D гироскоп баримал",
  variant = "stage",
  onPulse,
}: AlabasterSculpture3DProps) {
  const isAmbient = variant === "ambient";
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onPulseRef = useRef(onPulse);

  const simRef = useRef({
    yaw: 0.42,
    coreYaw: -0.7,
    pitch: 0.24,
    pointerYaw: 0,
    pointerPitch: 0,
    targetPointerYaw: 0,
    targetPointerPitch: 0,
    cursorX: 0.5,
    cursorY: 0.45,
    ringTheta: 0,
    spinBoost: 0,
    pulse: 0,
    t: 0,
  });

  useEffect(() => {
    onPulseRef.current = onPulse;
  }, [onPulse]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const speedFactor = reducedMotion ? 0.25 : 1;

    let width = 0;
    let height = 0;
    let rafId = 0;
    let roRaf = 0;
    let disposed = false;
    let inViewport = true;

    const lightDir = { x: -0.45, y: -0.72, z: 0.53 };
    const lightLen = Math.hypot(lightDir.x, lightDir.y, lightDir.z);
    const lx = lightDir.x / lightLen;
    const ly = lightDir.y / lightLen;
    const lz = lightDir.z / lightLen;

    const project = (p: Vec3, cx: number, cy: number, unit: number, fov: number) => {
      const scale = fov / (fov + p.z + 3.8);
      return {
        x: cx + p.x * unit * scale,
        y: cy + p.y * unit * scale,
        z: p.z,
        scale,
      };
    };

    const drawGimbalRing = (
      cx: number,
      cy: number,
      unit: number,
      fov: number,
      radius: number,
      tiltX: number,
      tiltZ: number,
      angleOffset: number,
      stroke: string,
      lineWidth: number,
      withTicks: boolean,
      tickColor: string,
      withSatellite: boolean,
      satelliteRgb: [number, number, number],
      half: "back" | "front"
    ) => {
      const st = simRef.current;
      const steps = 88;
      let started = false;
      ctx.beginPath();

      for (let s = 0; s <= steps; s++) {
        const theta = (s / steps) * Math.PI * 2 + angleOffset;
        const pLocal = {
          x: Math.cos(theta) * radius,
          y: Math.sin(theta) * radius,
          z: 0,
        };
        const pRot = rotatePoint(pLocal, st.pointerYaw * 0.52, tiltX, tiltZ);
        const match = half === "back" ? pRot.z < 0 : pRot.z >= 0;

        if (!match) {
          started = false;
          continue;
        }
        const pr = project(pRot, cx, cy, unit, fov);
        if (!started) {
          ctx.moveTo(pr.x, pr.y);
          started = true;
        } else {
          ctx.lineTo(pr.x, pr.y);
        }
      }
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();

      // Precision radial degree ticks along outer gimbal ring
      if (withTicks) {
        const tickCount = 36;
        ctx.strokeStyle = tickColor;
        ctx.lineWidth = 0.8;
        for (let i = 0; i < tickCount; i++) {
          const theta = (i / tickCount) * Math.PI * 2 + angleOffset;
          const isMajor = i % 3 === 0;
          const innerR = radius - (isMajor ? 0.085 : 0.042);
          const pA = rotatePoint(
            { x: Math.cos(theta) * innerR, y: Math.sin(theta) * innerR, z: 0 },
            st.pointerYaw * 0.52,
            tiltX,
            tiltZ
          );
          const pB = rotatePoint(
            { x: Math.cos(theta) * radius, y: Math.sin(theta) * radius, z: 0 },
            st.pointerYaw * 0.52,
            tiltX,
            tiltZ
          );
          if ((half === "back" && pB.z >= 0) || (half === "front" && pB.z < 0)) {
            continue;
          }
          const a = project(pA, cx, cy, unit, fov);
          const b = project(pB, cx, cy, unit, fov);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // Luminous coral satellite + subtle comet tail
      if (withSatellite) {
        for (let t = 6; t >= 0; t--) {
          const trailTheta = angleOffset - t * 0.06;
          const pLocal = {
            x: Math.cos(trailTheta) * radius,
            y: Math.sin(trailTheta) * radius,
            z: 0,
          };
          const pRot = rotatePoint(pLocal, st.pointerYaw * 0.52, tiltX, tiltZ);
          if ((half === "back" && pRot.z >= 0) || (half === "front" && pRot.z < 0)) {
            continue;
          }
          const pr = project(pRot, cx, cy, unit, fov);
          if (t === 0) {
            const r = 4.2 * (pr.scale / 1.15);
            ctx.beginPath();
            ctx.arc(pr.x, pr.y, r * 2.5, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${satelliteRgb[0]}, ${satelliteRgb[1]}, ${satelliteRgb[2]}, 0.16)`;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(pr.x, pr.y, r, 0, Math.PI * 2);
            ctx.fillStyle = `rgb(${satelliteRgb[0]}, ${satelliteRgb[1]}, ${satelliteRgb[2]})`;
            ctx.fill();
          } else {
            const fade = (1 - t / 7) * 0.45;
            ctx.beginPath();
            ctx.arc(pr.x, pr.y, Math.max(0.8, 2.2 * (1 - t / 8)), 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${satelliteRgb[0]}, ${satelliteRgb[1]}, ${satelliteRgb[2]}, ${fade.toFixed(3)})`;
            ctx.fill();
          }
        }
      }
    };

    const drawPolyhedron = (
      vertices: Vec3[],
      faces: [number, number, number][],
      yaw: number,
      pitch: number,
      roll: number,
      cx: number,
      cy: number,
      unit: number,
      fov: number,
      baseRgb: [number, number, number],
      litRgb: [number, number, number],
      faceAlpha: number,
      edgeStroke: (spec: number) => string,
      edgeWidth: number
    ) => {
      const transformed = vertices.map((v) => rotatePoint(v, yaw, pitch, roll));
      const projected = transformed.map((v) => project(v, cx, cy, unit, fov));

      const facesToDraw: {
        pts: { x: number; y: number }[];
        avgZ: number;
        brightness: number;
        specular: number;
      }[] = [];

      for (let i = 0; i < faces.length; i++) {
        const [aIdx, bIdx, cIdx] = faces[i];
        const a = transformed[aIdx];
        const b = transformed[bIdx];
        const c = transformed[cIdx];

        const ux = b.x - a.x;
        const uy = b.y - a.y;
        const uz = b.z - a.z;
        const vx = c.x - a.x;
        const vy = c.y - a.y;
        const vz = c.z - a.z;

        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;

        const nLen = Math.hypot(nx, ny, nz) || 1;
        const nnx = nx / nLen;
        const nny = ny / nLen;
        const nnz = nz / nLen;
        if (nnz <= -0.06) continue;

        const diffuse = Math.max(0, nnx * lx + nny * ly + nnz * lz);
        const rim = Math.max(0, 1 - Math.abs(nnz)) * 0.28;
        const brightness = Math.min(1, 0.14 + diffuse * 0.78 + rim * 0.3);
        const specular = Math.pow(diffuse, 6) * 0.36;

        facesToDraw.push({
          pts: [projected[aIdx], projected[bIdx], projected[cIdx]],
          avgZ: (a.z + b.z + c.z) / 3,
          brightness,
          specular,
        });
      }

      facesToDraw.sort((f1, f2) => f1.avgZ - f2.avgZ);

      for (let i = 0; i < facesToDraw.length; i++) {
        const face = facesToDraw[i];
        ctx.beginPath();
        ctx.moveTo(face.pts[0].x, face.pts[0].y);
        ctx.lineTo(face.pts[1].x, face.pts[1].y);
        ctx.lineTo(face.pts[2].x, face.pts[2].y);
        ctx.closePath();

        ctx.fillStyle = mixRgb(
          baseRgb,
          litRgb,
          face.brightness + face.specular * 0.4,
          faceAlpha
        );
        ctx.fill();

        ctx.strokeStyle = edgeStroke(face.specular);
        ctx.lineWidth = edgeWidth;
        ctx.lineJoin = "round";
        ctx.stroke();
      }
    };

    const drawFrame = () => {
      if (width <= 0 || height <= 0) return;
      const isDark = document.documentElement.classList.contains("dark");
      const st = simRef.current;

      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * (isAmbient ? 0.44 : 0.48) + Math.sin(st.t * 0.018) * 4;
      const unit = Math.min(width, height) * (isAmbient ? 0.44 : 0.5);
      const fov = isAmbient ? 5.1 : 4.9;

      // Subtle interactive cursor radial light pool inside frame
      const gx = width * st.cursorX;
      const gy = height * st.cursorY;
      const aura = ctx.createRadialGradient(gx, gy, 8, gx, gy, unit * (isAmbient ? 2.4 : 1.9));
      if (isDark) {
        aura.addColorStop(0, isAmbient ? "rgba(229, 193, 123, 0.085)" : "rgba(229, 193, 123, 0.12)");
        aura.addColorStop(0.5, isAmbient ? "rgba(244, 243, 239, 0.02)" : "rgba(244, 243, 239, 0.035)");
        aura.addColorStop(1, "rgba(0, 0, 0, 0)");
      } else {
        aura.addColorStop(0, isAmbient ? "rgba(216, 74, 50, 0.055)" : "rgba(216, 74, 50, 0.08)");
        aura.addColorStop(0.55, isAmbient ? "rgba(20, 20, 19, 0.015)" : "rgba(20, 20, 19, 0.025)");
        aura.addColorStop(1, "rgba(255, 255, 255, 0)");
      }
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, width, height);

      // Architectural ambient floor shadow (stage mode only)
      if (!isAmbient) {
        const shadowY = height * 0.81;
        const shadowW = unit * 0.58;
        const shadowGrad = ctx.createRadialGradient(
          cx,
          shadowY,
          2,
          cx,
          shadowY,
          shadowW
        );
        if (isDark) {
          shadowGrad.addColorStop(0, "rgba(0, 0, 0, 0.62)");
          shadowGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
        } else {
          shadowGrad.addColorStop(0, "rgba(20, 20, 19, 0.10)");
          shadowGrad.addColorStop(1, "rgba(20, 20, 19, 0)");
        }
        ctx.save();
        ctx.translate(cx, shadowY);
        ctx.scale(1, 0.22);
        ctx.beginPath();
        ctx.arc(0, 0, shadowW, 0, Math.PI * 2);
        ctx.fillStyle = shadowGrad;
        ctx.fill();
        ctx.restore();
      }

      const coralRgb: [number, number, number] = isDark
        ? [229, 193, 123]
        : [216, 74, 50];
      const coralStroke = isDark
        ? `rgba(229, 193, 123, ${isAmbient ? 0.34 : 0.54})`
        : `rgba(216, 74, 50, ${isAmbient ? 0.28 : 0.44})`;
      const monoRingStroke = isDark
        ? `rgba(244, 243, 239, ${isAmbient ? 0.11 : 0.16})`
        : `rgba(20, 20, 19, ${isAmbient ? 0.085 : 0.13})`;
      const tickColor = isDark
        ? `rgba(244, 243, 239, ${isAmbient ? 0.14 : 0.22})`
        : `rgba(20, 20, 19, ${isAmbient ? 0.11 : 0.18})`;
      const outerRingR = isAmbient ? 2.65 : 2.08;
      const innerRingR = isAmbient ? 2.18 : 1.76;

      // Back orbital rings (outer with degree ticks + inner coral satellite)
      drawGimbalRing(
        cx, cy, unit, fov, outerRingR,
        1.32 - st.pointerPitch * 0.22, 0.52, -st.ringTheta * 0.55,
        monoRingStroke, 0.9, true, tickColor, false, coralRgb, "back"
      );
      drawGimbalRing(
        cx, cy, unit, fov, innerRingR,
        1.14 + st.pointerPitch * 0.34, -0.36, st.ringTheta,
        coralStroke, 1.15, false, tickColor, true, coralRgb, "back"
      );

      // Click impulse wave
      if (st.pulse > 0) {
        const ease = 1 - Math.pow(1 - st.pulse, 3);
        const waveR = unit * (0.4 + ease * 1.35);
        const alpha = Math.max(0, 1 - st.pulse) * (isDark ? 0.55 : 0.42);
        ctx.beginPath();
        ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${coralRgb[0]}, ${coralRgb[1]}, ${coralRgb[2]}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(0.75, (1 - st.pulse) * 2);
        ctx.stroke();
      }

      // Back micro-nodes
      for (let i = 0; i < MICRO_NODES.length; i++) {
        const node = MICRO_NODES[i];
        const a = node.angle + st.ringTheta * 0.42;
        const p = rotatePoint(
          { x: Math.cos(a) * node.radius, y: node.elev, z: Math.sin(a) * node.radius },
          st.pointerYaw * 0.55,
          st.pointerPitch * 0.35,
          0
        );
        if (p.z >= 0) continue;
        const pr = project(p, cx, cy, unit, fov);
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, node.size * 0.72, 0, Math.PI * 2);
        ctx.fillStyle = isDark
          ? "rgba(244, 243, 239, 0.16)"
          : "rgba(20, 20, 19, 0.12)";
        ctx.fill();
      }

      // INNER counter-rotating champagne-gold / coral architectural core
      drawPolyhedron(
        CORE_VERTICES,
        CORE_FACES,
        st.coreYaw - st.pointerYaw * 0.65,
        -st.pitch * 0.8 + st.pointerPitch * 0.55,
        -0.22,
        cx, cy, unit, fov,
        isDark ? [168, 132, 66] : [20, 20, 19],
        isDark ? [240, 210, 148] : [216, 74, 50],
        isAmbient ? (isDark ? 0.36 : 0.28) : 0.92,
        (spec) =>
          isDark
            ? `rgba(255, 240, 205, ${((isAmbient ? 0.16 : 0.28) + spec * 0.25).toFixed(3)})`
            : `rgba(255, 255, 255, ${((isAmbient ? 0.14 : 0.22) + spec * 0.2).toFixed(3)})`,
        0.8
      );

      // OUTER translucent glass-porcelain monolith shell
      drawPolyhedron(
        MONOLITH_VERTICES,
        MONOLITH_FACES,
        st.yaw + st.pointerYaw,
        st.pitch + st.pointerPitch,
        0.08,
        cx, cy, unit, fov,
        isDark ? [28, 28, 26] : [220, 216, 209],
        isDark ? [82, 80, 74] : [255, 255, 254],
        isAmbient ? (isDark ? 0.26 : 0.22) : isDark ? 0.52 : 0.58,
        (spec) =>
          isDark
            ? `rgba(244, 243, 239, ${((isAmbient ? 0.11 : 0.2) + spec * 0.22).toFixed(3)})`
            : `rgba(20, 20, 19, ${((isAmbient ? 0.08 : 0.16) + spec * 0.14).toFixed(3)})`,
        0.9
      );

      // Front orbital rings
      drawGimbalRing(
        cx, cy, unit, fov, outerRingR,
        1.32 - st.pointerPitch * 0.22, 0.52, -st.ringTheta * 0.55,
        monoRingStroke, 0.95, true, tickColor, false, coralRgb, "front"
      );
      drawGimbalRing(
        cx, cy, unit, fov, innerRingR,
        1.14 + st.pointerPitch * 0.34, -0.36, st.ringTheta,
        coralStroke, 1.25, false, tickColor, true, coralRgb, "front"
      );

      // Front micro-nodes
      for (let i = 0; i < MICRO_NODES.length; i++) {
        const node = MICRO_NODES[i];
        const a = node.angle + st.ringTheta * 0.42;
        const p = rotatePoint(
          { x: Math.cos(a) * node.radius, y: node.elev, z: Math.sin(a) * node.radius },
          st.pointerYaw * 0.55,
          st.pointerPitch * 0.35,
          0
        );
        if (p.z < 0) continue;
        const pr = project(p, cx, cy, unit, fov);
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, node.size * 0.85, 0, Math.PI * 2);
        ctx.fillStyle =
          i === 0
            ? `rgb(${coralRgb[0]}, ${coralRgb[1]}, ${coralRgb[2]})`
            : isDark
              ? "rgba(244, 243, 239, 0.38)"
              : "rgba(20, 20, 19, 0.26)";
        ctx.fill();
      }
    };

    const resize = () => {
      if (disposed) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.round(rect.width * dpr);
      const nextH = Math.round(rect.height * dpr);
      width = rect.width;
      height = rect.height;
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawFrame();
    };

    const scheduleResize = () => {
      if (roRaf) window.cancelAnimationFrame(roRaf);
      roRaf = window.requestAnimationFrame(() => {
        roRaf = 0;
        resize();
      });
    };

    const ro = new ResizeObserver(scheduleResize);
    ro.observe(canvas);

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries[0]?.isIntersecting ?? true;
        inViewport = visible;
        if (visible && !document.hidden && !rafId) {
          rafId = window.requestAnimationFrame(tick);
        } else if (!visible && rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { threshold: 0.02 }
    );
    io.observe(canvas);

    const onPointerMove = (e: PointerEvent) => {
      if (!interactive || e.pointerType !== "mouse") return;
      const nx = e.clientX / Math.max(1, window.innerWidth) - 0.5;
      const ny = e.clientY / Math.max(1, window.innerHeight) - 0.5;
      simRef.current.targetPointerYaw = nx * 0.55;
      simRef.current.targetPointerPitch = ny * 0.34;

      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        simRef.current.cursorX = Math.max(0.1, Math.min(0.9, (e.clientX - rect.left) / rect.width));
        simRef.current.cursorY = Math.max(0.1, Math.min(0.9, (e.clientY - rect.top) / rect.height));
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });

    const tick = () => {
      if (disposed || !inViewport || document.hidden) {
        rafId = 0;
        return;
      }
      const st = simRef.current;
      st.pointerYaw += (st.targetPointerYaw - st.pointerYaw) * 0.06;
      st.pointerPitch += (st.targetPointerPitch - st.pointerPitch) * 0.06;
      st.yaw += (0.0048 + st.spinBoost) * speedFactor;
      st.coreYaw -= (0.0095 + st.spinBoost * 1.6) * speedFactor;
      st.ringTheta += (0.0085 + st.spinBoost * 1.35) * speedFactor;
      st.spinBoost *= 0.94;
      if (st.spinBoost < 0.0005) st.spinBoost = 0;
      st.t += speedFactor;

      if (st.pulse > 0) {
        st.pulse += 0.025;
        if (st.pulse >= 1) st.pulse = 0;
      }

      drawFrame();
      rafId = window.requestAnimationFrame(tick);
    };

    const themeObs = new MutationObserver(drawFrame);
    themeObs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    const onVis = () => {
      if (document.hidden) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (inViewport && !rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    document.addEventListener("visibilitychange", onVis);

    resize();
    drawFrame();
    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      if (roRaf) window.cancelAnimationFrame(roRaf);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("visibilitychange", onVis);
      themeObs.disconnect();
      io.disconnect();
      ro.disconnect();
    };
  }, [interactive, isAmbient]);

  const handleClick = () => {
    if (!interactive) return;
    const st = simRef.current;
    st.spinBoost = Math.min(0.11, st.spinBoost + 0.068);
    st.pulse = 0.02;
    onPulseRef.current?.();
  };

  if (isAmbient) {
    return (
      <div
        onClick={handleClick}
        aria-hidden="true"
        className={`select-none overflow-hidden cursor-pointer [mask-image:radial-gradient(ellipse_78%_76%_at_50%_48%,black_46%,transparent_98%)] [-webkit-mask-image:radial-gradient(ellipse_78%_76%_at_50%_48%,black_46%,transparent_98%)] ${className}`.trim()}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={label}
          className="block h-full w-full pointer-events-none"
        />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={`${label} — дарж эргүүлэх`}
      className={`group relative block w-full h-full cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text rounded-2xl ${className}`}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={label}
        className="block h-full w-full pointer-events-none"
      />
    </button>
  );
}
