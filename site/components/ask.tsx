// The statuswire command, the GitHub Action and the Claude plugin, for "Put it where your team already looks" (where.tsx).
// The answer under `check` is worked out from the page's own snapshot, in the words of statuswire-feeds/cli/statuswire.js.
// The two answers about a failed build are the examples in the READMEs, word for word, and say so: a page has no build to ask about.
// Claude's answer is worked out from the same snapshot, by the rules of the plugin's own skill (matangilabs/statuswire-plugin,
// plugin/skills/is-it-us-or-them): say what a service reports, never that it works, and that an incident is not proof.
// Vendor text is rendered as text only.
import { CircleCheckIcon, CircleXIcon, LoaderCircleIcon, PlugIcon, TriangleAlertIcon } from "lucide-react";
import type { Source } from "@/lib/feeds";
import { cn } from "@/lib/utils";
import { shown, useClip, Written } from "~/components/clip";
import { HUB, Marked, SYSTEM, WIDE } from "~/components/placements";
import type { Snapshot } from "~/lib/feed";

const ids = (sources: Source[]) => sources.map((s) => s.id).join(" ");
export const checkCommand = (sources: Source[]) => `npx statuswire check ${ids(sources)}`;

// ---------- the command ----------

type Entry = { label: "Incident" | "Unknown" | "Maintenance"; name: string; title: string; more: string[] };
const RANK = ["Incident", "Unknown", "Maintenance"];
const INK = { Incident: "text-[#ff8a80]", Unknown: "text-[#e3b778]", Maintenance: "text-[#8ab4ff]" };
const services = (n: number) => `${n} service${n === 1 ? "" : "s"}`;

function check(sources: Source[], now: Snapshot) {
  const list = sources.flatMap((s): Entry[] => {
    const v = now.vendors[s.id];
    if (!v || v.unread) return [{ label: "Unknown", name: s.name, title: "The status page could not be read", more: [`Reason: ${v?.unread ?? "Not read"}`, s.page] }];
    const open = (v.open ?? []).map((e): Entry => ({ label: v.state === "incident" && e.kind !== "maintenance" ? "Incident" : "Maintenance", name: s.name, title: e.title, more: [e.phase && `Status: ${e.phase}`, e.link].filter(Boolean) }));
    if (v.state === "incident" && !open.some((e) => e.label === "Incident")) open.push({ label: "Incident", name: s.name, title: "The status page reports an incident", more: [s.page] });
    if (v.state === "maintenance" && !open.length) open.push({ label: "Maintenance", name: s.name, title: "The status page reports maintenance", more: [s.page] });
    return open;
  });
  list.sort((a, b) => RANK.indexOf(a.label) - RANK.indexOf(b.label));
  const names = (label: string) => new Set(list.filter((e) => e.label === label).map((e) => e.name)).size;
  const bad = names("Incident"), unread = names("Unknown");
  const quiet = sources.filter((s) => !list.some((e) => e.name === s.name)).map((s) => s.name);
  return { list, quiet, head: `Open incidents: ${bad ? `${bad} of ${services(sources.length)}` : "none reported"}.${unread ? ` ${services(unread)} could not be read.` : ""}` };
}

const Prompt = ({ children }: { children: React.ReactNode }) => (
  <p className="text-white">
    <span className="text-neutral-500 select-none">$ </span>
    {children}
  </p>
);

function Answer({ head, list, rest, step = 9 }: { head: string; list: Entry[]; rest?: string; step?: number }) {
  const line = (k: number) => cn(step < k && "opacity-0"); // a terminal has no fades
  return (
    <div className="mt-3 space-y-3">
      <p className={cn("font-semibold text-white", line(1))}>{head}</p>
      {list.map((e, k) => (
        <div key={k} className={line(2)}>
          <p>
            <span className={INK[e.label]}>{e.label}</span> {e.name}: {e.title}
          </p>
          {e.more.map((m) => (
            <p key={m} className="pl-4 text-neutral-400">
              {m}
            </p>
          ))}
        </div>
      ))}
      {rest && <p className={line(3)}>{rest}</p>}
    </div>
  );
}

const Screen = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <div className={cn("overflow-hidden rounded-lg border border-black/40 bg-[#111113] font-mono text-neutral-300 wrap-anywhere dark:border-white/12", className)}>{children}</div>
);

const KEY = 34; // milliseconds a letter
type Asked = { sources: Source[]; now: Snapshot };
export function TerminalSmall({ sources, now }: Asked) {
  const a = check(sources, now);
  // One entry in a tile. The full size has the rest.
  const more = a.list.length - 1;
  const command = checkCommand(sources);
  const typed = 700 + command.length * KEY;
  const step = useClip([400, typed + 700, typed + 950, typed + 1200, typed + 1500]);
  return (
    <Screen className={cn("h-full px-3.5 py-3 text-[11.5px] leading-[1.6]", WIDE.beside)}>
      <Prompt>
        <Written on={step > 0} by="letter" ms={KEY}>
          {command}
        </Written>
      </Prompt>
      <Answer step={step - 1} head={a.head} list={a.list.slice(0, 1)} rest={[more > 0 && `${more} more ${more === 1 ? "entry" : "entries"} in the full answer`, a.quiet.length && `Nothing reported: ${a.quiet.join(", ")}`].filter(Boolean).join(". ")} />
    </Screen>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <p className="mb-2 text-sm text-secondary-foreground">{children}</p>;

export function Terminal({ sources, now }: Asked) {
  const a = check(sources, now);
  const box = "px-5 py-4 text-[13px] leading-[1.65]";
  return (
    <div className="grid gap-x-6 gap-y-8 lg:grid-cols-2">
      <div className="min-w-0">
        <Note>What they report right now. This is the live answer. Add --stop to exit 1 when one has an open incident.</Note>
        <Screen className={box}>
          <Prompt>{checkCommand(sources)}</Prompt>
          <Answer head={a.head} list={a.list} rest={a.quiet.length ? `Nothing reported: ${a.quiet.join(", ")}` : undefined} />
        </Screen>
      </div>
      <div className="min-w-0">
        <Note>What they reported since a build started, for after it failed. An example, with a made-up incident.</Note>
        <Screen className={box}>
          <Prompt>npx statuswire why stripe github npm</Prompt>
          <Answer
            head="Incidents in the last hour (from 2026-12-23 13:05 UTC): 1 of 3 services."
            list={[{ label: "Incident", name: "Stripe", title: "Elevated API errors", more: ["2026-12-23 13:12 to 13:40 UTC", "https://status.stripe.com/incidents/x"] }]}
            rest="Nothing reported at that time: GitHub, npm"
          />
        </Screen>
      </div>
    </div>
  );
}

// ---------- the Action ----------

export const STEP = `- uses: boffti/statuswire-action@v1
  with:
    services: stripe github npm`;
const JOB = `steps:
${STEP.replace(/^/gm, "  ")}
  - uses: actions/checkout@v7
  - run: npm ci && npm test`;
const STOP = `steps:
  - uses: boffti/statuswire-action@v1
    with:
      services: aws cloudflare
      stop: true
  - uses: actions/checkout@v7
  - run: ./deploy.sh`;
const USES = /(boffti\/statuswire-action@v1)/;

// The job's steps finish one after the other, the tests fail, and the step at the end says what was open meanwhile.
const Tick = ({ state }: { state: "waiting" | "running" | "ok" | "failed" }) =>
  state === "running" ? (
    <LoaderCircleIcon className="size-4 shrink-0 animate-spin text-[#9a6700] motion-reduce:animate-none dark:text-[#d29922]" strokeWidth={2} />
  ) : state === "failed" ? (
    <CircleXIcon className="size-4 shrink-0 text-[#d1242f] dark:text-[#f85149]" strokeWidth={2} />
  ) : state === "ok" ? (
    <CircleCheckIcon className="size-4 shrink-0 text-(--quiet)" strokeWidth={2} />
  ) : (
    <span className="m-0.5 size-3 shrink-0 rounded-full border-[1.5px] border-(--quiet) opacity-60" />
  );
const JOB_STEPS = ["statuswire-action@v1", "checkout@v7", "npm ci && npm test"];

export function ActionSmall() {
  // 1: the job starts. 2, 3: a step is done. 4: the tests fail. 5: the note.
  const step = useClip([300, 1300, 2000, 4000, 4700]);
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border lg:contents">
      <pre className={cn("shrink-0 border-b bg-card px-3.5 py-2.5 font-mono text-[11.5px] leading-[1.6] whitespace-pre-wrap wrap-anywhere text-muted-foreground", WIDE.under)}>
        <Marked code={STEP} mark={USES} />
      </pre>
      <div className={cn("flex flex-1 flex-col px-4 py-3.5 text-[13px] leading-snug", HUB, WIDE.beside)} style={{ fontFamily: SYSTEM }}>
        <p className="flex items-center gap-2 font-semibold">
          <Tick state={step > 3 ? "failed" : step ? "running" : "waiting"} /> {step > 3 ? "test failed" : step ? "test in progress" : "test queued"}
        </p>
        <ul className="mt-2 space-y-1 pl-1">
          {JOB_STEPS.map((name, k) => (
            <li key={name} className={cn("flex items-center gap-2", step <= k && "text-(--quiet)")}>
              <Tick state={step <= k ? "waiting" : step === k + 1 ? "running" : k === 2 ? "failed" : "ok"} /> {name}
            </li>
          ))}
        </ul>
        <div className={cn("mt-2.5 rounded-md border border-(--line) px-3 py-2", shown(step > 4))}>
          <p className="flex items-center gap-2 font-semibold">
            <TriangleAlertIcon className="size-4 shrink-0 text-[#9a6700] dark:text-[#d29922]" strokeWidth={2} /> statuswire
          </p>
          <p className="mt-1">Stripe: Elevated API errors</p>
          <p className="mt-0.5 text-(--quiet)">Since 13:07 UTC, still open</p>
        </div>
        <p className="mt-auto pt-2.5 text-xs text-(--quiet)">An example, with a made-up incident</p>
      </div>
    </div>
  );
}

export function Action() {
  const pre = "overflow-x-auto rounded-lg border bg-card px-5 py-4 font-mono text-[13px] leading-[1.65] text-muted-foreground";
  return (
    <div className="grid gap-x-6 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div className="min-w-0 space-y-6">
        <div>
          <Note>Put it first in the job, and list the services the job needs.</Note>
          <pre className={pre}>
            <Marked code={JOB} mark={USES} />
          </pre>
        </div>
        <div>
          <Note>Or stop before a deploy, while one of them has an open incident.</Note>
          <pre className={pre}>
            <Marked code={STOP} mark={/(stop: true)/} />
          </pre>
        </div>
      </div>
      <div className="min-w-0">
        <Note>If the job fails, the end of its log says what they reported meanwhile. An example, with a made-up incident.</Note>
        <div className={cn("overflow-hidden rounded-lg border border-(--line)", HUB)} style={{ fontFamily: SYSTEM }}>
          <p className="flex items-center gap-2 border-b border-(--line) px-4 py-3 text-sm font-semibold">
            <CircleXIcon className="size-4 text-[#d1242f] dark:text-[#f85149]" strokeWidth={2} /> test
          </p>
          <ul className="px-4 py-2 text-sm">
            {(["Run boffti/statuswire-action@v1", "Run actions/checkout@v7", "Run npm ci && npm test", "Post Run boffti/statuswire-action@v1"] as const).map((step, k) => (
              <li key={step} className="flex items-center gap-2 py-1.5">
                {k === 2 ? <CircleXIcon className="size-4 shrink-0 text-[#d1242f] dark:text-[#f85149]" strokeWidth={2} /> : <CircleCheckIcon className="size-4 shrink-0 text-(--quiet)" strokeWidth={2} />} {step}
              </li>
            ))}
          </ul>
          <div className="space-y-3 bg-[#0d1117] px-5 py-4 font-mono text-[12.5px] leading-[1.65] text-neutral-300 wrap-anywhere dark:border-t dark:border-(--line) dark:bg-[#010409]">
            <p>This job failed. What the listed services reported since this step began:</p>
            <Answer
              head="Incidents in the last 12 minutes (from 2026-12-23 13:05 UTC): 1 of 3 services."
              list={[{ label: "Incident", name: "Stripe", title: "Elevated API errors", more: ["Since 2026-12-23 13:07 UTC, still open", "https://status.stripe.com/incidents/example"] }]}
              rest="Nothing reported at that time: GitHub, npm"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- the Claude plugin ----------

// Claude's own colours and serif, kept inside the drawing.
const CLAUDE = "[--quiet:#6b6a63] [--said:#f0eee6] [--line:#dedcd1] bg-[#faf9f5] text-[#141413] dark:[--quiet:#a6a498] dark:[--said:#141413] dark:[--line:#45443f] dark:bg-[#262624] dark:text-[#faf9f5]";
const SERIF = { fontFamily: 'ui-serif, Georgia, Cambria, "Times New Roman", serif' };
const and = new Intl.ListFormat("en-GB", { type: "conjunction" });
const INSTALL = "/plugin install statuswire --marketplace matangilabs/statuswire-plugin";

const Said = ({ on, children }: { on: boolean; children: React.ReactNode }) => <p className={cn("max-w-[88%] self-end rounded-[14px] bg-(--said) px-3.5 py-2", shown(on, "translate-y-2"))}>{children}</p>;
const Used = ({ on, busy, children }: { on: boolean; busy: boolean; children: React.ReactNode }) => (
  <p className={cn("flex items-center gap-2 self-start rounded-lg border border-(--line) px-2.5 py-1.5 text-xs text-(--quiet)", shown(on))}>
    {busy ? <LoaderCircleIcon className="size-3.5 shrink-0 animate-spin" strokeWidth={1.75} /> : <PlugIcon className="size-3.5 shrink-0" strokeWidth={1.75} />} {children}
  </p>
);

function Asking({ sources, now, small }: Asked & { small?: boolean }) {
  const { list, quiet } = check(sources, now);
  const named = (label: Entry["label"]) => sources.map((s) => ({ name: s.name, titles: list.filter((e) => e.label === label && e.name === s.name).map((e) => e.title) })).filter((v) => v.titles.length);
  const bad = named("Incident");
  const unread = named("Unknown").map((v) => v.name);
  const calm = sources.map((s) => s.name).filter((n) => !unread.includes(n) && !bad.some((v) => v.name === n));
  // 1: the question. 2: the tool. 3: its answer is in, and Claude writes.
  const step = useClip([300, 1300, 2900]);
  return (
    <>
      <Said on={step > 0}>Our checkout fails. We use {and.format(sources.map((s) => s.name))}. Is it us, or them?</Said>
      <Used on={step > 1} busy={step === 2}>statuswire: Current problems</Used>
      <div className={cn("wrap-anywhere", small ? "space-y-2 text-[14px] leading-[1.45] lg:text-[15px]" : "space-y-3 text-base leading-normal")} style={SERIF}>
        <Written on={step > 2} by="word" ms={45}>
          {/* On a phone's tile, the first service and its first incident. The bento's large card has up to three. */}
          {(small ? bad.slice(0, 1) : bad).map(({ name, titles }) => (
            <div key={name}>
              <p>
                <b>{name}</b> reports {titles.length === 1 ? "an open incident" : `${titles.length} open incidents`}
                {small && titles.length > 3 ? ", such as:" : small && titles.length > 1 ? <><span className="lg:hidden">, such as</span>:</> : ":"}
              </p>
              <ul className="list-disc pl-5">
                {(small ? titles.slice(0, 3) : titles).map((t, k) => (
                  <li key={k} className={cn(small && k > 0 && "max-lg:hidden")}>
                    <span className={cn(small && "line-clamp-2")}>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {small && bad.length > 1 && <p>{and.format(bad.slice(1).map((v) => v.name))} {bad.length === 2 ? "reports" : "report"} one too.</p>}
          {bad.length > 0 && calm.length > 0 && <p>{and.format(calm)} {calm.length === 1 ? "reports" : "report"} no open incident.</p>}
          {unread.length > 0 && <p>I could not read the status {unread.length === 1 ? "page" : "pages"} of {and.format(unread)}.</p>}
          {bad.length > 0 ? (
            <p>An incident is a possible cause only if its time and the part it names fit your failure.</p>
          ) : (
            <p>{quiet.length === sources.length ? "None of them reports a problem right now" : "I see no open incident"}, so look at your own code, configuration and keys first.</p>
          )}
        </Written>
      </div>
    </>
  );
}

export function ClaudeSmall(p: Asked) {
  return (
    <div className={cn("flex h-full flex-col justify-center gap-3 rounded-lg border border-black/20 px-3.5 py-4 text-[13px] leading-snug lg:px-6 lg:text-sm", CLAUDE)} style={{ fontFamily: SYSTEM }}>
      <Asking {...p} small />
    </div>
  );
}

export function Claude(p: Asked) {
  return (
    <div className="grid gap-x-6 gap-y-8 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col">
        <Note>Start from a failure. The reports are live, the conversation is drawn.</Note>
        <div className={cn("flex flex-1 flex-col gap-4 rounded-lg border px-5 py-5 text-[15px] leading-normal", CLAUDE)} style={{ fontFamily: SYSTEM }}>
          <Asking {...p} />
        </div>
      </div>
      <div className="flex min-w-0 flex-col">
        <Note>Or start from your code, in Claude Code. An example, with a made-up project.</Note>
        <Screen className="flex-1 px-5 py-4 text-[13px] leading-[1.65]">
          <p className="text-white">{INSTALL}</p>
          <p className="mt-4 text-white">
            <span className="text-neutral-500 select-none">&gt; </span>Check the services this project depends on before I deploy.
          </p>
          <div className="mt-3 space-y-3">
            <p>I found 4 services, and none of them reports an open incident:</p>
            <ul>
              {[["Stripe", "package.json"], ["OpenAI", ".env.example"], ["GitHub", ".github/workflows"], ["Vercel", "vercel.json"]].map(([name, file]) => (
                <li key={name} className="flex gap-3">
                  <span className="w-16 shrink-0">{name}</span> <span className="text-neutral-400">{file}</span>
                </li>
              ))}
            </ul>
          </div>
        </Screen>
      </div>
    </div>
  );
}
