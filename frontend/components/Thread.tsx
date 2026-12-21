"use client";

import { useEffect, useRef } from "react";

/**
 * The cursor is a needle with a red thread hanging from its eye (verlet rope).
 * Over anything you can press, the thread loops into a knot around the needle.
 * Only for a fine pointer and when motion is allowed; touch keeps the native behaviour.
 */
export default function Thread() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const fine = window.matchMedia("(pointer: fine)").matches;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cv = ref.current;
    if (!fine || reduce || !cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    document.body.classList.add("needle");

    const N = 22, SEG = 8;
    const pts = Array.from({ length: N }, () => ({ x: -100, y: -100, ox: -100, oy: -100 }));
    let mx = -100, my = -100, seen = false, over = false, down = false, knot = 0;
    let w = 0, h = 0, dpr = 1, raf = 0;

    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      cv.width = w * dpr;
      cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const isPressable = (el: Element | null) =>
      Boolean(el?.closest("a, button, [role='button'], [role='switch'], label, select, summary, [data-knot]"));

    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      mx = e.clientX;
      my = e.clientY;
      if (!seen) {
        seen = true;
        pts.forEach((p, i) => {
          p.x = p.ox = mx;
          p.y = p.oy = my + i * SEG;
        });
      }
      over = isPressable(e.target as Element);
    };
    const pdown = () => (down = true);
    const pup = () => (down = false);
    const out = () => {
      seen = false;
      mx = my = -100;
    };

    const frame = () => {
      raf = requestAnimationFrame(frame);
      ctx.clearRect(0, 0, w, h);
      if (!seen) return;
      knot += ((over ? 1 : 0) - knot) * 0.15;

      // integrate
      for (let i = 1; i < N; i++) {
        const p = pts[i];
        const vx = (p.x - p.ox) * 0.96;
        const vy = (p.y - p.oy) * 0.96;
        p.ox = p.x;
        p.oy = p.y;
        p.x += vx;
        p.y += vy + 0.45;
      }
      pts[0].x = mx;
      pts[0].y = my;
      const seg = SEG * (1 - knot * 0.55) * (down ? 0.7 : 1);
      for (let k = 0; k < 6; k++) {
        for (let i = 0; i < N - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          const dx = b.x - a.x, dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 0.001;
          const diff = (d - seg) / d;
          if (i === 0) {
            b.x -= dx * diff;
            b.y -= dy * diff;
          } else {
            a.x += dx * diff * 0.5;
            a.y += dy * diff * 0.5;
            b.x -= dx * diff * 0.5;
            b.y -= dy * diff * 0.5;
          }
        }
      }

      // thread
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#D2452E";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < N - 1; i++) {
        const xc = (pts[i].x + pts[i + 1].x) / 2;
        const yc = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
      }
      ctx.stroke();

      // knot loop around the needle when over something pressable
      if (knot > 0.02) {
        ctx.beginPath();
        ctx.lineWidth = 2;
        ctx.arc(mx, my, 6 + 10 * knot, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * knot);
        ctx.stroke();
      }

      // needle eye
      ctx.fillStyle = "#EFE8DA";
      ctx.beginPath();
      ctx.arc(mx, my, down ? 3.2 : 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#0E1330";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    };

    size();
    raf = requestAnimationFrame(frame);
    window.addEventListener("resize", size);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", pdown, { passive: true });
    window.addEventListener("pointerup", pup, { passive: true });
    document.documentElement.addEventListener("pointerleave", out);
    return () => {
      cancelAnimationFrame(raf);
      document.body.classList.remove("needle");
      window.removeEventListener("resize", size);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", pdown);
      window.removeEventListener("pointerup", pup);
      document.documentElement.removeEventListener("pointerleave", out);
    };
  }, []);

  return <canvas ref={ref} className="thread-canvas" aria-hidden="true" />;
}
