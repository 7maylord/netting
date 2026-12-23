"use client";

import { useEffect, useState } from "react";
import { decoded } from "@/lib/decoded";

const STEPS = 12;

/** Text that resolves from encrypted-looking characters, left to right, in half a second: when it appears and when it changes. */
export default function Decode({ text }: { text: string }) {
  const [at, setAt] = useState({ text, step: 0 });
  useEffect(() => {
    let step = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? STEPS : 0;
    const t = setInterval(() => {
      setAt({ text, step: ++step });
      if (step >= STEPS) clearInterval(t);
    }, 40);
    return () => clearInterval(t);
  }, [text]);
  return decoded(text, at.text === text ? at.step : 0, STEPS);
}
