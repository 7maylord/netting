"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";

const at = (d: number) => ({ "--d": `${d}s` }) as CSSProperties;
const Firm = ({ x, y, tone }: { x: number; y: number; tone: string }) => <circle cx={x} cy={y} r={9} fill={`var(--${tone})`} />;

const ART = {
  // hidden orders fill the pool; only the price tier they reach lights up
  pool: (
    <>
      <rect className="track" x={1} y={28} width={238} height={16} rx={8} />
      <rect className="part" x={3} y={30} width={68} height={12} rx={6} style={at(0)} />
      <rect className="part" x={74} y={30} width={46} height={12} rx={6} style={at(0.35)} />
      <rect className="part" x={123} y={30} width={62} height={12} rx={6} style={at(0.7)} />
      <path className="tier" d="M80 20V52" style={at(0.45)} />
      <path className="tier" d="M160 20V52" style={at(1)} />
      <path className="tier off" d="M222 20V52" />
    </>
  ),
  // the debt goes round; the smallest one is gone
  loop: (
    <>
      <path className="debt" pathLength={1} d="M42 51L104 23" style={at(0)} />
      <path className="debt" pathLength={1} d="M136 23L198 51" style={at(0.35)} />
      <path className="paid" d="M198 58H42" style={at(0.75)} />
      <Firm x={28} y={57} tone="sky" />
      <Firm x={120} y={16} tone="madder" />
      <Firm x={212} y={57} tone="kola" />
    </>
  ),
  // a covered amount moves from one firm to the other
  pay: (
    <>
      <path className="track" d="M28 36H212" />
      <rect className="sent" x={148} y={25} width={46} height={22} rx={6} />
      <Firm x={14} y={36} tone="madder" />
      <Firm x={226} y={36} tone="kola" />
    </>
  ),
};

/** One step of a trade. Its drawing plays once when it scrolls into view, and again when pointed at. */
export default function Step({ art, title, text, href, go }: { art: keyof typeof ART; title: string; text: string; href: string; go: string }) {
  const li = useRef<HTMLLIElement>(null);
  const [plays, setPlays] = useState(0);
  const play = () => setPlays((n) => n + 1);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      play();
    }, { rootMargin: "0px 0px -30% 0px" });
    seen.observe(li.current!);
    return () => seen.disconnect();
  }, []);
  return (
    <li ref={li} onPointerEnter={(e) => e.pointerType === "mouse" && play()}>
      <svg key={plays} className={`step-art ${plays ? "play" : ""}`} viewBox="0 0 240 72" aria-hidden="true">
        {ART[art]}
      </svg>
      <h3>{title}</h3>
      <p className="muted">{text}</p>
      <Link className="linkish" href={href}>
        {go}
      </Link>
    </li>
  );
}
