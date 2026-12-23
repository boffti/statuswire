"use client";

// Alerts: one message in Slack, Discord or any webhook when a vendor on a wall opens, updates or resolves an incident.
// The feed service sends them (lib/alerts.ts); this page adds, checks and deletes them. Reads: this browser's walls, the
// subscriptions kept in this browser, and each one's state from the feed service. Stores: those subscriptions'
// ids and manage keys (localStorage), and a sign-in's state while Slack or Discord has the tab (sessionStorage).
import { BellIcon, CopyIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AppShell } from "@/components/app-shell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CheckboxGroup } from "@/components/ui/checkbox-group";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toastManager } from "@/components/ui/toast";
import { ago, Hint, Logo } from "@/components/wall";
import { AlertsError, create, info, type Info, type Kept, KEPT_KEY, MAX_VENDORS, NAME, OAUTH_KEY, onKept, parseKept, type Provider, parseStop, readKept, readReturn, redirectUri, remove, sameVendors, setVendors, startSignIn, status, type Status, test, writeKept } from "@/lib/alerts";
import { POPULAR } from "@/lib/feeds";
import { LIVE } from "@/lib/live";
import { find, load, newId, onWalls, wallsSnapshot, type Wall } from "@/lib/walls";

const named = (w: Wall) => w.name.trim() || "Untitled wall";
// The catalogue services on a wall: the only ones the feed service reads. Pasted feeds are left out.
const vendorsOf = (w: Wall) => POPULAR.filter((p) => w.ids.includes(p.id));
const KIND = { slack: "Slack", discord: "Discord", json: "Webhook" };
const nameOf = (id: string) => POPULAR.find((p) => p.id === id)?.name ?? id;
const still = () => () => {};
const said = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

type Service = null | { off: string } | { unreachable: string } | Info;
// Each kept subscription as the feed service sees it. gone: it answered 401 or 404, so it was deleted somewhere else.
type Seen = Status | { gone: true } | { error: string };

export function Alerts() {
  const raw = useSyncExternalStore(onWalls, wallsSnapshot, () => null);
  const walls = useMemo(() => (raw ? load(null, raw, newId).state : null), [raw]);
  const [service, setService] = useState<Service>(null);
  const keptRaw = useSyncExternalStore(onKept, () => localStorage.getItem(KEPT_KEY), () => null);
  const kept = useMemo(() => parseKept(keptRaw), [keptRaw]);
  const [seen, setSeen] = useState<Record<string, Seen>>({});
  const [now, setNow] = useState(0);
  const asked = useSyncExternalStore(still, () => new URLSearchParams(location.search).get("wall"), () => null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ wall: string; ids: string[] } | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ hint: string; secret: string } | null>(null);
  const [deleting, setDeleting] = useState<Kept | null>(null);
  const [stopping, setStopping] = useState<{ id: string; key: string } | null>(null);

  const save = writeKept;
  const look = (k: Kept) =>
    status(k).then(
      (s) => {
        setNow(Date.now());
        setSeen((x) => ({ ...x, [k.id]: s }));
      },
      (e) => setSeen((x) => ({ ...x, [k.id]: e instanceof AlertsError && (e.status === 401 || e.status === 404) ? { gone: true } : { error: said(e) } })),
    );
  // `then`: what to do once the feed service has said alerts are on.
  const connect = (then?: () => void) =>
    info().then(
      (i) => {
        setService(i);
        readKept().forEach(look);
        then?.();
      },
      (e) => setService(e instanceof AlertsError && e.status === 404 ? { off: e.message } : { unreachable: said(e) }),
    );

  // Adds one subscription: the feed service sends the test message first, and keeps it only if that arrives.
  const add = async (body: Parameters<typeof create>[0], wall: string | undefined, what: string) => {
    setBusy(what);
    setProblem(null);
    try {
      const c = await create(body);
      const k: Kept = { id: c.id, manage: c.manage, hint: c.hint, kind: c.kind, channel: c.channel, vendors: body.vendors, wall };
      save([...readKept().filter((x) => x.id !== c.id), k]);
      look(k);
      if (c.secret) setSecret({ hint: c.hint, secret: c.secret });
      if (body.url) setUrl("");
      toastManager.add({ title: `Test message sent to ${c.channel ?? c.hint}`, description: `Alerts for ${body.vendors.length} ${body.vendors.length === 1 ? "service" : "services"} will be posted there.`, type: "success" });
    } catch (e) {
      setProblem(said(e));
    } finally {
      setBusy(null);
    }
  };

  // Once, on opening: a sign-in coming back from Slack or Discord, and a stop link. The sign-in's code and state leave
  // the address bar at once, before anything is sent; the wall it was started for stays, as ?wall=.
  useEffect(() => {
    const back = readReturn(location.search, sessionStorage.getItem(OAUTH_KEY));
    const stop = parseStop(location.hash);
    if (back) {
      sessionStorage.removeItem(OAUTH_KEY);
      history.replaceState(null, "", location.pathname + ("wall" in back && back.wall ? `?wall=${encodeURIComponent(back.wall)}` : "") + location.hash);
    }
    if (!LIVE) return;
    connect(() => {
      if (stop) setStopping(stop);
      if (back && "error" in back) setProblem(back.error);
      else if (back) void add({ provider: back.provider, code: back.code, redirect_uri: redirectUri(location.origin), vendors: back.vendors }, back.wall, back.provider);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unstop = () => {
    setStopping(null);
    history.replaceState(null, "", location.pathname + location.search);
  };
  const stopNow = async () => {
    if (!stopping) return;
    const { id, key } = stopping;
    unstop();
    try {
      await remove(id, key);
      const k = readKept().find((x) => x.id === id);
      save(readKept().filter((x) => x.id !== id));
      toastManager.add({ title: "Alerts stopped", description: k?.kind === "discord" ? "Discord keeps the webhook it made: remove it in the channel's settings." : "Nothing more will be posted there.", type: "success" });
    } catch (e) {
      toastManager.add({ title: "The alerts could not be stopped", description: said(e), type: "error" });
    }
  };

  const deleteNow = async (k: Kept) => {
    try {
      await remove(k.id, k.manage);
    } catch (e) {
      if (!(e instanceof AlertsError && (e.status === 401 || e.status === 404))) return void toastManager.add({ title: "The alert could not be deleted", description: said(e), type: "error" });
    }
    save(readKept().filter((x) => x.id !== k.id));
    toastManager.add({ title: "Alert deleted", description: k.kind === "discord" ? "Discord keeps the webhook it made: remove it in the channel's settings." : "Nothing more will be posted there.", type: "success", timeout: k.kind === "discord" ? 15_000 : undefined });
  };
  const forget = (k: Kept) => save(readKept().filter((x) => x.id !== k.id));
  const sendTest = async (k: Kept) => {
    setBusy(`test:${k.id}`);
    try {
      await test(k);
      toastManager.add({ title: `Test message sent to ${k.channel ?? k.hint}`, type: "success" });
    } catch (e) {
      toastManager.add({ title: "The test message did not arrive", description: said(e), type: "error" });
    }
    await look(k);
    setBusy(null);
  };
  const match = async (k: Kept, vendors: string[]) => {
    setBusy(`match:${k.id}`);
    try {
      const s = await setVendors(k, vendors);
      setSeen((x) => ({ ...x, [k.id]: s }));
      save(readKept().map((x) => (x.id === k.id ? { ...x, vendors: s.vendors } : x)));
      toastManager.add({ title: `Alerts now cover ${s.vendors.length} ${s.vendors.length === 1 ? "service" : "services"}`, type: "success" });
    } catch (e) {
      toastManager.add({ title: "The services could not be changed", description: said(e), type: "error" });
    }
    setBusy(null);
  };

  if (!LIVE || (service && "off" in service))
    return (
      <Off heading={service && "off" in service ? service.off : "Alerts are off on this copy"}>
        {LIVE
          ? "Whoever runs this copy has not turned alerts on in its feed service."
          : process.env.NEXT_PUBLIC_NO_RELAY
            ? "Alerts are sent by a feed service, and this copy was built without one (NEXT_PUBLIC_FEEDS_URL)."
            : "Alerts are sent by a feed service, and this copy was started without one (FEEDS_URL)."} The wall can still notify this browser about incidents while it is open: turn it on in the wall&apos;s menu.
      </Off>
    );
  if (service && "unreachable" in service)
    return (
      <Off heading="The feed service could not be reached" action={<Button variant="outline" size="sm" onClick={() => (setService(null), connect())}>Try again</Button>}>
        {service.unreachable}
      </Off>
    );

  const wall = walls && (find(walls, chosen ?? "") ?? find(walls, asked ?? "") ?? find(walls, walls.current) ?? walls.walls[0]);
  const vendors = wall ? vendorsOf(wall) : [];
  const ticked = picked && wall && picked.wall === wall.id ? picked.ids : vendors.map((v) => v.id);
  const tooMany = ticked.length > MAX_VENDORS;
  const ready = !!wall && ticked.length > 0 && !tooMany && !busy;
  const buttons = service ? (["slack", "discord"] as Provider[]).filter((p) => service[p]) : [];

  return (
    <AppShell here="alerts" title="Alerts">
      <div className="flex min-h-0 flex-1 px-5 py-6 sm:px-8 lg:overflow-y-auto">
        <div className="min-w-0 max-w-3xl flex-1 space-y-12">
          <Section id="new" title="New alert" hint="One message when a service you pick opens, updates or resolves an incident, in the vendor's own words. A test message is sent first, and the alert is kept only if it arrives.">
            {!walls || !service ? (
              <Skeleton className="h-48 w-full" />
            ) : (
              <div className="space-y-6">
                {walls.walls.length > 1 && (
                  <Field className="sm:grid sm:grid-cols-[200px_1fr] sm:items-center sm:gap-6">
                    <FieldLabel>Wall</FieldLabel>
                    <Select items={walls.walls.map((w) => ({ value: w.id, label: named(w) }))} value={wall!.id} onValueChange={(v) => v && setChosen(v)}>
                      <SelectTrigger aria-label="Wall" className="max-w-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        {walls.walls.map((w) => (
                          <SelectItem key={w.id} value={w.id}>
                            {named(w)}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </Field>
                )}

                <fieldset>
                  <legend className="mb-1 text-sm font-medium">Services</legend>
                  <p className="mb-3 text-sm text-muted-foreground">
                    {vendors.length ? `${ticked.length} of ${vendors.length} on ${named(wall!)} ticked.` : `${named(wall!)} has no catalogue services.`}
                    {wall!.custom.length > 0 && ` Its ${wall!.custom.length} pasted ${wall!.custom.length === 1 ? "feed is" : "feeds are"} left out: the feed service reads catalogue services only.`}
                    {tooMany && ` At most ${MAX_VENDORS} per alert: untick ${ticked.length - MAX_VENDORS}.`}
                  </p>
                  {vendors.length > 0 && (
                    <CheckboxGroup aria-label="Services" value={ticked} onValueChange={(ids) => setPicked({ wall: wall!.id, ids })} className="grid max-h-80 grid-cols-1 gap-2 overflow-y-auto rounded-xl border p-3 sm:grid-cols-2">
                      {vendors.map((v) => (
                        <label key={v.id} className="flex min-w-0 items-center gap-2 text-sm">
                          <Checkbox value={v.id} />
                          <Logo source={v} small />
                          <span className="truncate">{v.name}</span>
                        </label>
                      ))}
                    </CheckboxGroup>
                  )}
                </fieldset>

                <div className="space-y-4">
                  {buttons.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {buttons.map((p) => (
                        <Button key={p} disabled={!ready} loading={busy === p} onClick={() => startSignIn(p, (service as Info)[p]!, ticked, wall!.id)}>
                          Add to {NAME[p]}
                        </Button>
                      ))}
                      <span className="text-xs text-muted-foreground">{buttons.map((p) => NAME[p]).join("'s or ")}&apos;s own page asks which channel to post in. Nothing else is asked for.</span>
                    </div>
                  )}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (ready && url.trim()) void add({ url: url.trim(), vendors: ticked }, wall!.id, "paste");
                    }}
                  >
                    <Field>
                      <FieldLabel>{buttons.length ? "Or paste a webhook address" : "Webhook address"}</FieldLabel>
                      <div className="flex w-full max-w-xl gap-2">
                        <Input type="url" inputMode="url" placeholder="https://hooks.slack.com/services/…" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" spellCheck={false} />
                        <Button type="submit" variant="outline" disabled={!ready || !url.trim()} loading={busy === "paste"}>
                          Add
                        </Button>
                      </div>
                      <FieldDescription>A Slack or Discord webhook, or any HTTPS address that takes JSON. Any other address gets signed messages, with a secret shown once.</FieldDescription>
                    </Field>
                  </form>
                </div>

                {problem && (
                  <Alert variant="error">
                    <AlertTitle>Nothing was added</AlertTitle>
                    <AlertDescription>{problem}</AlertDescription>
                  </Alert>
                )}
                {secret && (
                  <Alert variant="success">
                    <AlertTitle>Signing secret for {secret.hint}</AlertTitle>
                    <AlertDescription className="space-y-2">
                      <p>Shown once: copy it now. statuswire cannot show it again. Your receiver checks each message&apos;s webhook-signature header with it (Standard Webhooks).</p>
                      <div className="flex items-center gap-2">
                        <code className="min-w-0 flex-1 truncate rounded-md border bg-background px-2 py-1 font-mono text-xs">{secret.secret}</code>
                        <Button variant="outline" size="sm" onClick={() => copy(secret.secret)}>
                          <CopyIcon strokeWidth={1.5} /> Copy
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setSecret(null)}>
                          Done
                        </Button>
                      </div>
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            )}
          </Section>

          <Section id="yours" title="Your alerts" hint="Kept in this browser. Clearing its site data loses them here; the stop link in any alert message still works.">
            {kept.length === 0 ? (
              <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">No alerts in this browser.</p>
            ) : (
              <ul className="divide-y rounded-xl border">
                {kept.map((k) => (
                  <Row key={k.id} k={k} seen={seen[k.id]} now={now} wall={walls && k.wall ? find(walls, k.wall) : undefined} busy={busy} onTest={() => sendTest(k)} onMatch={(v) => match(k, v)} onDelete={() => setDeleting(k)} onForget={() => forget(k)} />
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the alert to {deleting && (deleting.channel ?? deleting.hint)}?</AlertDialogTitle>
            <AlertDialogDescription>
              Nothing more is posted there, and the feed service deletes it and its send records. It cannot be brought back; you can add it again.
              {deleting?.kind === "discord" && " Discord keeps the webhook it made: remove it in the channel's settings."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" />}>Cancel</AlertDialogClose>
            <AlertDialogClose render={<Button variant="destructive" onClick={() => deleting && deleteNow(deleting)} />}>Delete alert</AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>

      <AlertDialog open={!!stopping} onOpenChange={(o) => !o && unstop()}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>Stop these alerts?</AlertDialogTitle>
            <AlertDialogDescription>Nothing more is posted where the message with this link came from, and the feed service deletes the alert. You can add alerts again at any time.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" />}>Keep them</AlertDialogClose>
            <AlertDialogClose render={<Button variant="destructive" onClick={stopNow} />}>Stop alerts</AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </AppShell>
  );
}

// One subscription kept in this browser, as the feed service last answered for it.
function Row({ k, seen, now, wall, busy, onTest, onMatch, onDelete, onForget }: { k: Kept; seen?: Seen; now: number; wall?: Wall; busy: string | null; onTest: () => void; onMatch: (vendors: string[]) => void; onDelete: () => void; onForget: () => void }) {
  const s = seen && "id" in seen ? seen : null;
  const vendors = s?.vendors ?? k.vendors;
  const onWall = wall ? vendorsOf(wall).map((v) => v.id).slice(0, MAX_VENDORS) : [];
  const differs = !!s && !!wall && onWall.length > 0 && !sameVendors(onWall, s.vendors);
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge variant="outline">{KIND[k.kind] ?? "Webhook"}</Badge>
        <span className="min-w-0 truncate text-sm font-medium">{s?.channel ?? k.channel ?? s?.hint ?? k.hint}</span>
        {(s?.channel ?? k.channel) && <span className="truncate font-mono text-xs text-muted-foreground">{s?.hint ?? k.hint}</span>}
        <span className="ml-auto flex items-center gap-1">
          {!(seen && "gone" in seen) && (
            <Button variant="ghost" size="xs" onClick={onTest} loading={busy === `test:${k.id}`} disabled={!!busy}>
              Send test
            </Button>
          )}
          <Button variant="ghost" size="xs" className="text-destructive-foreground" onClick={seen && "gone" in seen ? onForget : onDelete}>
            {seen && "gone" in seen ? "Forget it" : "Delete"}
          </Button>
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        <Hint render={<button type="button" className="underline decoration-dotted underline-offset-2">{vendors.length} {vendors.length === 1 ? "service" : "services"}</button>}>{vendors.length ? vendors.map(nameOf).join(", ") : "No services"}</Hint>
        {wall && ` from ${named(wall)}`}
        {s && (s.last ? ` · last message ${ago(new Date(s.last.at), now)}, ${s.last.status >= 200 && s.last.status < 300 ? "delivered" : s.last.status ? `answered ${s.last.status}` : "no answer"}` : " · no alerts sent yet")}
        {s && s.dropped > 0 && ` · ${s.dropped} not sent over the limit of 20 an hour`}
      </p>
      {!seen && <Skeleton className="h-4 w-48" />}
      {seen && "error" in seen && <p className="text-xs text-muted-foreground">Could not be checked just now: {seen.error}</p>}
      {seen && "gone" in seen && (
        <Alert>
          <AlertDescription>The feed service no longer has this alert. It may have been stopped from a message&apos;s link, or deleted in another browser.</AlertDescription>
        </Alert>
      )}
      {s?.paused && (
        <Alert variant="warning">
          <AlertTitle>Paused: {s.paused}</AlertTitle>
          <AlertDescription>
            <Button variant="outline" size="xs" className="mt-1" onClick={onTest} loading={busy === `test:${k.id}`} disabled={!!busy}>
              Send a test and turn back on
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {differs && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {named(wall!)} has {onWall.length} {onWall.length === 1 ? "service" : "services"} now, not the same ones.
          <Button variant="outline" size="xs" onClick={() => onMatch(onWall)} loading={busy === `match:${k.id}`} disabled={!!busy}>
            Match this wall
          </Button>
        </div>
      )}
    </li>
  );
}

function Section({ id, title, hint, children }: { id: string; title: string; hint: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-[15px] font-medium">
        {title}
      </h2>
      <p className="mt-1 mb-4 text-sm text-muted-foreground">{hint}</p>
      {children}
    </section>
  );
}

function Off({ heading, action, children }: { heading: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <AppShell here="alerts" title="Alerts">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BellIcon strokeWidth={1.5} />
          </EmptyMedia>
          <EmptyTitle className="text-base font-medium">{heading}</EmptyTitle>
          <EmptyDescription>{children}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>{action ?? <Button variant="outline" size="sm" render={<Link href="/" />}>Open the wall</Button>}</EmptyContent>
      </Empty>
    </AppShell>
  );
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toastManager.add({ title: "Signing secret copied", type: "success" });
  } catch {
    toastManager.add({ title: "The secret could not be copied", description: "Select it and copy it by hand.", type: "error" });
  }
}
