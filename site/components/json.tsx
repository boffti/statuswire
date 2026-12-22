// JSON, coloured by kind: keys, strings, and numbers with true, false and null, punctuation quieter. A "state" value
// keeps its state colour, as everywhere else on the page; no other token uses those three. Vendor text inside it is
// rendered as text only, and long strings wrap.
import { cn } from "@/lib/utils";

const STATE: Record<string, string> = { '"ok"': "text-sig-ok", '"incident"': "text-sig-down", '"maintenance"': "text-sig-maint" };
const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
const STRING = "text-[#8a5300] dark:text-[#e3b778]";
const LITERAL = "text-[#7a3fa8] dark:text-[#c9a6ee]";

export function Json({ value, className }: { value: unknown; className?: string }) {
  const text = JSON.stringify(value, null, 2);
  const out: React.ReactNode[] = [];
  let last = 0;
  let prev = "";
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = !!m[2];
    out.push(
      <span key={m.index} className={key ? "text-foreground" : (prev === '"state"' && STATE[m[0]]) || (m[1] ? STRING : LITERAL)}>
        {key ? m[1] : m[0]}
      </span>,
    );
    if (key) out.push(m[2]);
    prev = key ? m[1] : "";
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return <pre className={cn("font-mono text-[12.5px] leading-[1.65] wrap-anywhere whitespace-pre-wrap text-muted-foreground", className)}>{out}</pre>;
}
