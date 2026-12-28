import { KNOT_BEADS, KNOT_SEGS } from "@/lib/knot";

/** The Netting mark: a trefoil knot of red thread; three beads are three firms in one debt loop. */
export default function KnotMark({ size = 24, beads = true, title }: { size?: number; beads?: boolean; title?: string }) {
  return (
    <svg viewBox="9 9 46 44" width={size} height={size} fill="none" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <g stroke="#D2452E" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
        {KNOT_SEGS.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      {beads && (
        <g fill="#EFE8DA" stroke="#0E1330" strokeWidth={1.5}>
          {KNOT_BEADS.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={3.6} />
          ))}
        </g>
      )}
    </svg>
  );
}
