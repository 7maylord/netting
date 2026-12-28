/** The ten icons, drawn with the round line ends of the logo. The word next to one is its name, so screen readers skip it. */
const DRAWINGS = {
  /** shows what is encrypted */
  eye: (
    <>
      <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9.5" rx="2.5" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  check: <path d="M5 12.8l4.6 4.7L19 7.5" />,
  alert: <path d="M12 5v9M12 18.5v.01" />,
  /** opens a menu */
  down: <path d="M6 9.5l6 6 6-6" />,
  /** opens a page */
  right: <path d="M9.5 6l6 6-6 6" />,
  /** leaves Netting */
  out: <path d="M7 17L17 7M8.5 7H17v8.5" />,
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  cross: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  copy: (
    <>
      <rect x="9" y="9" width="11.5" height="11.5" rx="2.5" />
      <path d="M15 5.5A2.5 2.5 0 0 0 12.5 3.5H6A2.5 2.5 0 0 0 3.5 6v6.5A2.5 2.5 0 0 0 5.5 15" />
    </>
  ),
};

export default function Icon({ name }: { name: keyof typeof DRAWINGS }) {
  return (
    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
      {DRAWINGS[name]}
    </svg>
  );
}
