import type { ReactNode } from "react";

/** One of the two examples at the top of the landing page: what it is worth, two states to choose from, and a drawing to play with. */
export default function Example({ title, text, states, hint, children }: {
  title: string;
  text: ReactNode;
  states: { label: string; on: boolean; show: () => void }[];
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="example panel">
      <div className="example-in">
        <div className="example-text">
          <h3>{title}</h3>
          <p>{text}</p>
          <div className="chips" role="group" aria-label={`${title}, the example`}>
            {states.map((s) => (
              <button key={s.label} className="chip" aria-pressed={s.on} onClick={s.show}>
                {s.label}
              </button>
            ))}
          </div>
          <p className="example-hint muted" aria-live="polite">
            {hint}
          </p>
        </div>
        {children}
      </div>
    </div>
  );
}
