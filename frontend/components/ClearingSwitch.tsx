"use client";

import { useNet } from "@/lib/net";
import { InvoiceStatus } from "@/lib/types";
import { Choice } from "./Page";

/** The firm's choice on clearing, for its next invoices and for the ones it has. */
export default function ClearingSwitch() {
  const { me, stage, snap, engine, run, refresh, clearing, setClearing, checkLoops } = useNet();
  const mine = snap.invoices.filter((i) => i.mine && (i.status === InvoiceStatus.Active || (i.status === InvoiceStatus.Proposed && i.mine === "creditor")));
  const different = (on: boolean) => mine.filter((i) => i.clears[i.mine!] !== on).map((i) => i.id);
  const off = different(true).length;

  const choose = (on: boolean) => {
    const ids = different(on);
    if (!me || !engine || !ids.length) return setClearing(on);
    void run(on ? "Turning clearing on" : "Turning clearing off", async (step) => {
      await engine.setClearing(me, ids, on, step);
      setClearing(on);
      await refresh();
      if (on) void checkLoops();
    });
  };

  return (
    <Choice on={clearing} set={choose} disabled={stage !== "ready"} title="Let loops go through my invoices">
      {clearing
        ? `On${mine.length ? ` for ${off ? `${mine.length - off} of ` : ""}${mine.length} open invoice${mine.length === 1 ? "" : "s"}` : " for your next invoices"}. You can turn it off at any time.`
        : "Off. No loop can touch your invoices."}
    </Choice>
  );
}

/** What the firm agrees to with that switch. Shown wherever it can be turned on. */
export function ClearingTerms() {
  return (
    <p className="muted small" style={{ margin: 0 }}>
      You owe Ada, Ada owes Musa, Musa owes you: the smallest of the three amounts comes off all of them. What you owe and what you are owed go down by
      the same amount, so you lose nothing. Each firm in a loop learns that one amount, which is all that was left on the smallest invoice. In a loop of
      three, you can also tell that your two partners trade with each other, and so can they.
    </p>
  );
}
