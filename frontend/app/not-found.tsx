import Link from "next/link";

export default function NotFound() {
  return (
    <section className="page-head" style={{ justifyItems: "start" }}>
      <h1>Page not found</h1>
      <p className="lede">There is nothing at this address.</p>
      <Link className="btn red" href="/ledger">
        Open your ledger
      </Link>
    </section>
  );
}
