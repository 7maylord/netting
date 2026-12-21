"use client";

import { useEffect, useRef } from "react";

/**
 * The page background is a loom: vertical warp threads that part around the pointer
 * (or a finger), then settle back. Drawn only while something moves.
 */
export default function Loom() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, gap = 34;
    let px = -9999, py = -9999, tx = -9999, ty = -9999, force = 0, targetForce = 0;
    let raf = 0, running = false;

    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      gap = w < 600 ? 26 : 34;
      cv.width = w * dpr;
      cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const R = Math.min(220, w * 0.28);
      ctx.lineWidth = 1;
      for (let x = gap / 2; x < w; x += gap) {
        const dx0 = x - px;
        ctx.beginPath();
        const near = Math.abs(dx0) < R * 1.2;
        ctx.strokeStyle = near ? "rgba(239,232,218,0.085)" : "rgba(239,232,218,0.045)";
        if (!near || force < 0.01) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
        } else {
          for (let y = 0; y <= h; y += 12) {
            const dy = y - py;
            const d = Math.sqrt(dx0 * dx0 + dy * dy);
            let off = 0;
            if (d < R) {
              const k = 1 - d / R;
              off = Math.sign(dx0 || 1) * k * k * 38 * force;
            }
            if (y === 0) ctx.moveTo(x + off, y);
            else ctx.lineTo(x + off, y);
          }
        }
        ctx.stroke();
      }
    };

    const tick = () => {
      px += (tx - px) * 0.18;
      py += (ty - py) * 0.18;
      force += (targetForce - force) * 0.08;
      draw();
      if (Math.abs(tx - px) > 0.3 || Math.abs(ty - py) > 0.3 || Math.abs(targetForce - force) > 0.005) {
        raf = requestAnimationFrame(tick);
      } else running = false;
    };
    const kick = () => {
      if (!running && !reduce) {
        running = true;
        raf = requestAnimationFrame(tick);
      }
    };

    const move = (e: PointerEvent) => {
      if (px < -9000) {
        px = e.clientX;
        py = e.clientY;
      }
      tx = e.clientX;
      ty = e.clientY;
      targetForce = 1;
      kick();
    };
    const leave = () => {
      targetForce = 0;
      kick();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") leave();
    };

    size();
    window.addEventListener("resize", size);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", move, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", move);
      window.removeEventListener("pointerup", up);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  return <canvas ref={ref} className="loom-canvas" aria-hidden="true" />;
}
