import Link from "next/link";

export default function NotFound() {
  return (
    <section className="frayed">
      <svg viewBox="0 0 420 120" aria-hidden="true">
        <path d="M10 60 C80 10, 130 110, 190 60" fill="none" stroke="#D2452E" strokeWidth="4" strokeLinecap="round" />
        <path d="M190 60 l6 -9 M190 60 l9 -3 M190 60 l7 6" stroke="#D2452E" strokeWidth="2" strokeLinecap="round" />
        <path d="M232 60 l-7 -8 M232 60 l-9 2 M232 60 l-6 8" stroke="#D2452E" strokeWidth="2" strokeLinecap="round" />
        <path d="M232 60 C290 10, 340 110, 410 60" fill="none" stroke="#D2452E" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 10" />
      </svg>
      <span className="kicker">404</span>
      <h1>
        This thread <em>is cut.</em>
      </h1>
      <p className="lede">There is no page here. The loop is still whole elsewhere.</p>
      <Link className="btn red" href="/">
        Back to the loop
      </Link>
    </section>
  );
}
