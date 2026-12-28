import Link from "next/link";
import { PageHead } from "@/components/Page";

export default function NotFound() {
  return (
    <>
      <PageHead title="Page not found" lede="There is nothing at this address." />
      <Link className="btn red" href="/ledger">
        Open your ledger
      </Link>
    </>
  );
}
