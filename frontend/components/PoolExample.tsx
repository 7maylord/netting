"use client";

import { useState } from "react";
import { ORDERS, priceFor, SAVED, type Shop, SHOPS, TIERS } from "@/lib/example";
import { money } from "@/lib/format";
import { useFx } from "@/lib/fx";
import Example from "./Example";

/**
 * The group buy on the landing page: what a bag costs Chidi alone, and what it costs with two more shops.
 * Press a shop to let it join; the buttons do the same.
 */
const SPOTS: Record<Shop, { x: number; tone: string }> = { Chidi: { x: 100, tone: "#D2452E" }, Bola: { x: 290, tone: "#C78CC4" }, Ngozi: { x: 460, tone: "#D9B48F" } };
const BAR = { x: 20, y: 252, width: 520, height: 56, rx: 10 };
const END = (TIERS.at(-1)!.from * 4n) / 3n; // the bar has room for a third more than the best price needs
const long = (bags: bigint) => Number((bags * BigInt(BAR.width)) / END);
const bags = (n: bigint) => `${n.toLocaleString("en-US")} bags`;

export default function PoolExample() {
  useFx(); // re-render when the shown currency or the rate changes
  const [joined, setJoined] = useState<Shop[]>(["Chidi"]);
  const price = priceFor(joined), all = joined.length === SHOPS.length;
  /** Orders stand in the bar one after the other, as the shops came. */
  const start = (n: Shop) => BAR.x + joined.slice(0, joined.indexOf(n)).reduce((t, m) => t + long(ORDERS[m]), 0);
  return (
    <Example
      title="Buy together"
      text={
        <>
          Three shops join their orders for rice. That saves Chidi <b>{money(SAVED)}</b>.
        </>
      }
      states={[
        { label: "Alone", on: joined.length === 1, show: () => setJoined(["Chidi"]) },
        { label: "Together", on: all, show: () => setJoined(SHOPS) },
      ]}
      hint={
        all
          ? `All three get ${money(price, true)} a bag and 30 days to pay. No shop sees another's order.`
          : joined.length > 1
            ? "One more shop to go."
            : "Chidi's order is too small for the best price. Press the other two shops."
      }
    >
      <svg viewBox="0 0 560 420" role="img" aria-label={`${joined.join(" and ")} ${all ? "together pay" : joined.length > 1 ? "pay" : "alone pays"} ${money(price, true)} a bag`}>
        <defs>
          <clipPath id="bar">
            <rect {...BAR} />
          </clipPath>
          {/* the dye of an encrypted amount */}
          <pattern id="dye" width="18" height="18" patternUnits="userSpaceOnUse" patternTransform="scale(1.5)">
            <rect width="18" height="18" fill="var(--indigo-600)" />
            {[4.5, 13.5].flatMap((x) => [4.5, 13.5].map((y) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.4" fill="var(--cotton)" opacity="0.38" />))}
            <circle cx="9" cy="9" r="4.8" fill="none" stroke="var(--cotton)" strokeOpacity="0.22" />
          </pattern>
        </defs>
        <rect className="track" {...BAR} />
        <g clipPath="url(#bar)">
          {joined.map((n) => (
            <rect key={n} className="order" x={start(n)} y={BAR.y} width={long(ORDERS[n]) - 3} height={BAR.height} fill={n === "Chidi" ? SPOTS.Chidi.tone : "url(#dye)"} />
          ))}
        </g>
        {TIERS.map((t) => {
          const x = BAR.x + long(t.from);
          return (
            <g key={x} className={`level ${t.price === price ? "on" : ""}`}>
              <path d={`M${x} ${BAR.y}v${BAR.height + 12}`} />
              <text className="amount" x={x} y={350}>
                {money(t.price, true)} a bag
              </text>
              <text className="sub" x={x} y={380}>
                from {bags(t.from)}
              </text>
            </g>
          );
        })}
        {joined.map((n) => {
          // as straight down as the shop's own order in the bar allows
          const from = SPOTS[n].x, to = Math.min(Math.max(from, start(n) + 16), start(n) + long(ORDERS[n]) - 16);
          return <path key={n} className="thread" pathLength={1} stroke={SPOTS[n].tone} d={`M${from} 170C${from} 214 ${to} 206 ${to} ${BAR.y - 2}`} />;
        })}
        {SHOPS.map((n) => {
          const { x, tone } = SPOTS[n], inside = joined.includes(n);
          return (
            <g key={n} className={inside ? "" : "join"} onClick={() => inside || setJoined([...joined, n])}>
              {!inside && <circle className="halo" cx={x} cy={96} r={36} />}
              <circle cx={x} cy={96} r={28} fill={tone} />
              <text x={x} y={50}>
                {n}
              </text>
              <text className="sub" x={x} y={156}>
                {n === "Chidi" ? bags(ORDERS[n]) : inside ? "encrypted" : "Press to join"}
              </text>
            </g>
          );
        })}
      </svg>
    </Example>
  );
}
