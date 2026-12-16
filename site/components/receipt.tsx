// The price section's artifact: what a statuswire wall costs, itemised. Every line is a fact about the code.
const LINES = [
  ["Services on the wall", "no limit"],
  ["Seats", "none, no accounts"],
  ["The feed service", "no key"],
  ["Running your own copy", "MIT licence"],
  ["Paid tier", "there isn't one"],
] as const;

// A torn bottom edge, cut with a mask so it works on any background.
const TORN = {
  mask: "radial-gradient(circle at 7px 100%, transparent 6px, #000 6.5px) bottom / 14px 14px repeat-x, linear-gradient(#000, #000) top / 100% calc(100% - 7px) no-repeat",
} as const;

export function Receipt() {
  return (
    <div className="w-full max-w-[380px] justify-self-end bg-card px-7 pt-7 pb-10 font-mono text-[13px] text-secondary-foreground shadow-[0_20px_48px_-24px_rgb(0_0_0/0.4)]" style={TORN}>
      <p className="text-center font-sans text-base font-medium text-foreground">statuswire</p>
      <p className="mt-1 text-center text-xs text-muted-foreground">One wall, every month</p>
      <div className="my-5 border-t border-dashed border-border" />
      <dl className="grid gap-3">
        {LINES.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4">
            <dt className="text-foreground">{k}</dt>
            <dd className="row-span-2 self-start tabular-nums">$0.00</dd>
            <dd className="text-xs text-muted-foreground">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="my-5 border-t border-dashed border-border" />
      <p className="flex items-baseline justify-between text-foreground">
        <span>Total</span>
        <span className="text-[22px] font-medium tabular-nums">$0.00</span>
      </p>
      <p className="mt-6 text-center text-xs text-muted-foreground">Nothing to pay, so nothing to cancel</p>
    </div>
  );
}
