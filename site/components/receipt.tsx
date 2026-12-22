// The price section: a paid aggregator's bill beside a statuswire receipt for the wall in the hero. The paid bill is
// StatusGator's Corporate plan as its pricing page lists it (statusgator.com/plans, checked December 2026); change the
// figures and CHECKED together. Every statuswire line is a fact about the code. Vendor names render as text only.
import { Logo } from "@/components/wall";
import type { Source } from "@/lib/feeds";

const CHECKED = "December 2026";
const PAID = [
  ["Corporate plan", "billed annually, $3,288 a year", "$274.00"],
  ["150 monitors", "one per service", "included"],
  ["10 users", "people who sign in to set it up", "included"],
  ["5 boards", "one status page each", "included"],
  ["Unlimited notifications", "", "included"],
  ["12 months of history", "", "included"],
] as const;

const FREE = [
  ["TV wall mode", "fills the screen, keeps it awake"],
  ["View links", "read-only, the list stays in the link"],
  ["Embeds and badges", "a wall in a page, a badge in a README"],
  ["Alerts", "to Slack, Discord or a webhook"],
  ["Accounts", "optional, on your own copy, no per-seat price"],
  ["Running your own copy", "MIT licence"],
] as const;

// A torn bottom edge, cut with a mask so it works on any background.
const TORN = {
  mask: "radial-gradient(circle at 7px 100%, transparent 6px, #000 6.5px) bottom / 14px 14px repeat-x, linear-gradient(#000, #000) top / 100% calc(100% - 7px) no-repeat",
} as const;

const RULE = <div className="my-5 border-t border-dashed border-border" />;

function Line({ name, note, price, logo }: { name: string; note?: string; price: string; logo?: Source }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4">
      <dt className="flex min-w-0 items-center gap-2.5">
        {logo && <Logo source={logo} small />}
        <span className="min-w-0">
          <span className="block">{name}</span>
          {note && <span className="block text-xs text-muted-foreground">{note}</span>}
        </span>
      </dt>
      <dd className="tabular-nums">{price}</dd>
    </div>
  );
}

export function PaidBill() {
  return (
    <div className="w-full rounded-lg border bg-muted/40 px-7 pt-7 pb-8 font-mono text-[13px] text-muted-foreground">
      <p className="font-sans text-base font-medium text-secondary-foreground">StatusGator</p>
      <p className="mt-1 text-xs">Invoice, per month</p>
      {RULE}
      <dl className="grid gap-3">
        {PAID.map(([k, note, v]) => (
          <Line key={k} name={k} note={note} price={v} />
        ))}
      </dl>
      {RULE}
      <p className="flex items-baseline justify-between text-secondary-foreground">
        <span>Total</span>
        <span className="text-[22px] font-medium tabular-nums">$274.00</span>
      </p>
      <p className="mt-6 text-xs">
        Prices from StatusGator&rsquo;s pricing page, checked {CHECKED}. Billed monthly, the same plan is $299 a month.
      </p>
    </div>
  );
}

export function Receipt({ sources, total }: { sources: Source[]; total: number }) {
  const rest = total - sources.length;
  return (
    <div className="w-full bg-card px-7 pt-7 pb-10 font-mono text-[13px] text-foreground shadow-[0_20px_48px_-24px_rgb(0_0_0/0.4)]" style={TORN}>
      <p className="font-sans text-base font-medium">statuswire</p>
      <p className="mt-1 text-xs text-muted-foreground">The wall at the top, every month</p>
      {RULE}
      <dl className="grid gap-3">
        {sources.length ? sources.map((s) => <Line key={s.id} name={s.name} price="$0.00" logo={s} />) : <Line name="Services on the wall" price="$0.00" />}
        {rest > 0 && <Line name={`${rest} other services in the catalogue`} note="add any of them, no limit" price="$0.00" />}
      </dl>
      {RULE}
      <dl className="grid gap-3">
        {FREE.map(([k, note]) => (
          <Line key={k} name={k} note={note} price="$0.00" />
        ))}
      </dl>
      {RULE}
      <p className="flex items-baseline justify-between">
        <span>Total</span>
        <span className="text-[28px] font-medium tabular-nums">$0.00</span>
      </p>
      <p className="mt-6 text-center text-xs text-muted-foreground">Nothing to pay, so nothing to cancel</p>
    </div>
  );
}
