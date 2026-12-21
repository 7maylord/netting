"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Press and hold to seal: the wax ring fills, then the action runs. Holding is the
 * "are you sure" for an action that sends encrypted data on chain. Keyboard and
 * reduced-motion users get a normal press.
 */
export default function PressSeal({
  onSeal,
  children,
  disabled,
  ms = 900,
}: {
  onSeal: () => void;
  children: ReactNode;
  disabled?: boolean;
  ms?: number;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [p, setP] = useState(0);
  const raf = useRef(0);
  const start = useRef(0);
  const reduce = useRef(false);

  useEffect(() => {
    reduce.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return () => cancelAnimationFrame(raf.current);
  }, []);

  const begin = (e: React.PointerEvent) => {
    if (disabled || e.button !== 0) return;
    if (reduce.current) return; // click handles it
    ref.current?.setPointerCapture(e.pointerId);
    start.current = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - start.current) / ms);
      setP(k);
      if (k >= 1) {
        setP(0);
        onSeal();
        return;
      }
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  const end = () => {
    cancelAnimationFrame(raf.current);
    setP(0);
  };

  return (
    <button
      ref={ref}
      type="button"
      className="press"
      disabled={disabled}
      style={{ ["--p" as string]: p }}
      onPointerDown={begin}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerLeave={end}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        // keyboard (detail 0) or reduced motion: a plain press
        if (e.detail === 0 || reduce.current) onSeal();
      }}
    >
      <span className="wax" aria-hidden="true">
        <svg viewBox="0 0 16 16" fill="none" stroke="#EFE8DA" strokeWidth="1.8" strokeLinecap="round">
          <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
          <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
        </svg>
      </span>
      <span>{children}</span>
      <span className="sr-only"> (press and hold)</span>
    </button>
  );
}
