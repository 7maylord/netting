"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { DEBTS, LEAST } from "@/lib/example";
import { money } from "@/lib/format";

const AMOUNTS = DEBTS.flatMap((d) => [d.owed, d.owed - LEAST]).filter(Boolean); // before and after clearing
const noise = (a: number, b: number) => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;

/**
 * Background threads that bend around the pointer, then settle.
 * On the landing page, sealed amounts also travel down them. They open near the pointer (or near a spot
 * that circles the hero, until there is one) and stop where the hero ends. Drawn only while something moves.
 */
export default function Loom() {
  const ref = useRef<HTMLCanvasElement>(null);
  const landing = usePathname() === "/";

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const font = getComputedStyle(cv).fontFamily;
    const born = performance.now();
    let w = 0, h = 0, gap = 34, R = 220;
    let px = -9999, py = -9999, tx = -9999, ty = -9999, force = 0, targetForce = 0, pointed = false;
    let raf = 0;

    /** Where the travelling amounts stop: the bottom of the landing page's hero, or 0 when it is out of view. */
    const heroEnd = () => (landing ? Math.max(0, document.querySelector(".hero")?.getBoundingClientRect().bottom ?? 0) : 0);

    /** From here down the amounts stay sealed: the example cards would cut them off. */
    const cards = () => document.querySelector(".example")?.getBoundingClientRect().top ?? 0;

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      gap = w < 600 ? 26 : 34;
      R = Math.min(220, w * 0.28);
      cv.width = w * dpr;
      cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(performance.now());
    };

    /** 1 at the pointer, 0 from R outwards. */
    const near = (x: number, y: number) => Math.max(0, 1 - Math.hypot(x - px, y - py) / R) * force;
    const bend = (x: number, y: number) => Math.sign(x - px || 1) * near(x, y) ** 2 * 20;

    const draw = (now: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1;
      const bottom = heroEnd(), top = bottom && cards();
      ctx.font = `500 12px ${font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let i = 0, x = gap / 2; x < w; i++, x += gap) {
        // the threads are strung from the top when the landing page opens
        const strung = landing && !reduce ? 1 - (1 - Math.min(1, Math.max(0, (now - born - (x / w) * 500) / 700))) ** 3 : 1;
        const end = h * strung;
        const close = Math.abs(x - px) < R && force > 0.01;
        ctx.beginPath();
        ctx.strokeStyle = close ? "rgba(239,232,218,0.085)" : "rgba(239,232,218,0.045)";
        ctx.moveTo(x, 0);
        if (close) for (let y = 0; y <= end; y += 12) ctx.lineTo(x + bend(x, y), y);
        else ctx.lineTo(x, end);
        ctx.stroke();

        if (!bottom || i % 2) continue;
        const speed = 7 + noise(i, 0) * 9; // px a second
        const lane = h + 60;
        for (let j = 0; j < lane / 130; j++) {
          const y = ((j * 130 + noise(i, 1) * 130 + (reduce ? 0 : (now / 1000) * speed)) % lane) - 30;
          const shown = Math.min(1, (bottom - y) / 80);
          if (y > end || shown <= 0) continue;
          const open = Math.min(1, near(x, y) * 2.2) * Math.min(1, Math.max(0, (top - y) / 40));
          ctx.fillStyle = `rgba(140,151,214,${0.3 * shown * (1 - open)})`;
          ctx.fillRect(x - 1.5 + bend(x, y), y - 7, 3, 14);
          if (open < 0.05) continue;
          ctx.fillStyle = `rgba(224,163,59,${0.75 * shown * open})`;
          ctx.fillText(money(AMOUNTS[(i + j) % AMOUNTS.length], true), x, y);
        }
      }
    };

    const tick = (now: number) => {
      const bottom = heroEnd();
      const amounts = bottom > 0;
      if (amounts && !pointed) {
        const a = (now - born) / 4000 - 2.2;
        tx = w * (0.5 + 0.42 * Math.cos(a));
        ty = (bottom / 2) * (1.05 + 0.78 * Math.sin(a));
        targetForce = 0.9;
        if (px < -9000) [px, py] = [tx, ty];
      }
      px += (tx - px) * 0.18;
      py += (ty - py) * 0.18;
      force += (targetForce - force) * 0.08;
      draw(now);
      const moving = Math.abs(tx - px) > 0.3 || Math.abs(ty - py) > 0.3 || Math.abs(targetForce - force) > 0.005;
      raf = amounts || moving ? requestAnimationFrame(tick) : 0;
    };
    const kick = () => {
      if (!raf && !reduce) raf = requestAnimationFrame(tick);
    };

    const move = (e: PointerEvent) => {
      if (px < -9000) [px, py] = [e.clientX, e.clientY];
      tx = e.clientX;
      ty = e.clientY;
      targetForce = 1;
      pointed = true;
      kick();
    };
    const leave = () => {
      targetForce = 0;
      pointed = false;
      kick();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") leave();
    };
    const scroll = () => (reduce ? draw(performance.now()) : kick());

    size();
    kick();
    window.addEventListener("resize", size);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", move, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    window.addEventListener("pointercancel", up, { passive: true });
    if (landing) window.addEventListener("scroll", scroll, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("scroll", scroll);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, [landing]);

  return <canvas ref={ref} className="loom-canvas" aria-hidden="true" />;
}
