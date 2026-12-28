"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Icon from "@/components/Icon";
import { Choice, NeedMe, PageHead } from "@/components/Page";
import { money, sym, toUnits } from "@/lib/format";
import { useNet } from "@/lib/net";

type Row = { qty: string; price: string };

export default function NewPool() {
  const { me, engine, run, refresh, savePoolMeta, snap, clearing } = useNet();
  const router = useRouter();
  const [product, setProduct] = useState("");
  const [unit, setUnit] = useState("bag");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>([
    { qty: "500", price: "11000" },
    { qty: "1000", price: "10000" },
  ]);
  const [days, setDays] = useState("3");
  const [credit, setCredit] = useState("30");
  const [clears, setClears] = useState<boolean | null>(null); // null: as the firm chose for all its invoices
  const [busy, setBusy] = useState(false);

  const parsed = rows.map((r) => {
    try {
      const q = BigInt(r.qty || "0");
      const p = toUnits(r.price || "0");
      return { minQty: q, unitPrice: p };
    } catch {
      return null;
    }
  });
  const problems: string[] = [];
  if (!product.trim()) problems.push("Name the product.");
  if (parsed.some((t) => !t || t.minQty <= 0n || t.unitPrice <= 0n)) problems.push("Each tier needs a quantity and a price above zero.");
  if (parsed.some((t) => t && t.minQty > 1_000_000n)) problems.push("A tier quantity can be at most 1,000,000.");
  if (parsed.some((t) => t && t.unitPrice > 1_000_000_000_000n)) problems.push(`A unit price can be at most 1,000,000 ${sym}.`);
  parsed.forEach((t, i) => {
    if (i > 0 && t && parsed[i - 1] && t.minQty <= parsed[i - 1]!.minQty) problems.push(`Tier ${i + 1} must need more units than tier ${i}.`);
    if (i > 0 && t && parsed[i - 1] && t.unitPrice >= parsed[i - 1]!.unitPrice) problems.push(`Tier ${i + 1} must be cheaper per unit than tier ${i}.`);
  });
  const d = Number(days), c = Number(credit);
  if (!(d > 0 && d <= 60)) problems.push("The pool must stay open for more than 0 and at most 60 days.");
  if (!(c >= 0 && c <= 365 && Number.isInteger(c))) problems.push("Credit is 0 to 365 whole days.");

  const open = async () => {
    if (problems.length || !me || !engine) return;
    setBusy(true);
    const deadline = (snap.now || Math.floor(Date.now() / 1000)) + Math.round(d * 86400);
    const id = await run("Opening the pool", (step) => engine.openPool(me, parsed as { minQty: bigint; unitPrice: bigint }[], deadline, c, clears ?? clearing, step));
    setBusy(false);
    if (id) {
      await savePoolMeta({ poolId: id, product: product.trim(), unit: unit.trim() || "unit", note: note.trim() || undefined });
      await refresh();
      router.push(`/market/${id}`);
    }
  };

  return (
    <>
      <PageHead
        title="Open a pool"
        lede="Set up to three public price tiers. Shops join with private order sizes. Only you can see who they are, and you see each order only if the pool reaches a tier."
      />
      <NeedMe why="open a pool">
        <div className="grid-2">
          <div className="panel">
            <label className="field">
              <span>Product</span>
              <input className="input" value={product} onChange={(e) => setProduct(e.target.value)} placeholder="e.g. Long-grain parboiled rice" maxLength={80} />
            </label>
            <div className="grid-3">
              <label className="field">
                <span>Unit</span>
                <input className="input" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="e.g. 50 kg bag" maxLength={30} />
              </label>
              <label className="field">
                <span>Note for buyers (optional)</span>
                <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Free delivery" maxLength={140} />
              </label>
            </div>
            <fieldset className="field">
              <legend>Price tiers (public)</legend>
              <div className="tiers">
                <div aria-hidden="true">
                  <span>From how many</span>
                  <span>Price each, in {sym}</span>
                </div>
                {rows.map((r, i) => (
                  <div key={i}>
                    <input
                      className="input"
                      inputMode="numeric"
                      aria-label={`Tier ${i + 1} minimum units`}
                      value={r.qty}
                      onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/\D/g, "") } : x)))}
                      placeholder="e.g. 2000"
                    />
                    <input
                      className="input"
                      inputMode="decimal"
                      aria-label={`Tier ${i + 1} unit price in ${sym}`}
                      value={r.price}
                      onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))}
                      placeholder="e.g. 9200"
                    />
                    {rows.length > 1 && (
                      <button className="btn" type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Remove tier ${i + 1}`}>
                        <Icon name="cross" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {rows.length < 3 && (
                <button className="linkish" type="button" onClick={() => setRows([...rows, { qty: "", price: "" }])}>
                  <Icon name="plus" />
                  Add a tier
                </button>
              )}
            </fieldset>
            <div className="grid-3">
              <label className="field">
                <span>Open for (days)</span>
                <input className="input" inputMode="decimal" value={days} onChange={(e) => setDays(e.target.value)} />
              </label>
              <label className="field">
                <span>Credit after close (days)</span>
                <input className="input" inputMode="numeric" value={credit} onChange={(e) => setCredit(e.target.value)} />
              </label>
            </div>
            <Choice on={clears ?? clearing} set={setClears} title="Let loops go through its invoices">
              What your buyers owe you can then be cleared against what you owe.
            </Choice>
            <div className="row">
              <button className="btn red" onClick={open} disabled={busy || problems.length > 0}>
                {busy ? "Opening…" : "Open the pool"}
              </button>
              {problems.length > 0 && <span className="small muted">{problems[0]}</span>}
            </div>
          </div>
          <div className="panel">
            <h3>Preview: {product || "your product"}</h3>
            <div className="ladder">
              {parsed.map((t, i) =>
                t ? (
                  <div className="rung" key={i}>
                    <span className="q">≥ {t.minQty.toLocaleString()}</span>
                    <span className="bar">
                      <i style={{ ["--w" as string]: `${30 + i * 30}%` }} />
                    </span>
                    <b>
                      {money(t.unitPrice)} <span className="muted">/{unit || "unit"}</span>
                    </b>
                  </div>
                ) : null,
              )}
            </div>
            <p className="small muted">
              Buyers pay {c || 0} days after the pool closes. If no tier is reached, the pool fails and nobody owes anything.
            </p>
          </div>
        </div>
      </NeedMe>
    </>
  );
}
