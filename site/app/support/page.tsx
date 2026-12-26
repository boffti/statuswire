import type { Metadata } from "next";
import { A, DocPage, FEEDS_GH, GH, Section } from "~/components/doc-page";

export const metadata: Metadata = { title: "Support: statuswire", description: "Get help with statuswire, the plugin for AI assistants, the feed service and alerts." };

export default function Support() {
  return (
    <DocPage title="Support" lede="Tell us what is wrong or missing. Issues are public, so leave out personal details, webhook addresses and keys.">
      <Section title="Get help">
        <ul>
          <li>
            <strong>The plugin, the connector, or a wrong status:</strong> <A href={`${FEEDS_GH}/issues/new/choose`}>open an issue for the feed service</A>.
          </li>
          <li>
            <strong>The wall, alerts or your account:</strong> <A href={`${GH}/issues/new/choose`}>open an issue for the wall</A>.
          </li>
          <li>
            <strong>A security or privacy problem:</strong> <A href={`${GH}/security/advisories/new`}>report it privately</A>. Only the maintainers see it.
          </li>
        </ul>
      </Section>
      <Section title="Use it in an AI assistant">
        <p>Add a remote MCP server with this address and no sign-in:</p>
        <p>
          <code className="font-mono text-[15px] break-all text-foreground">https://feeds.statuswire.foo/mcp</code>
        </p>
        <p>Then ask, for example:</p>
        <ul>
          <li>&ldquo;Does GitHub report a problem right now?&rdquo;</li>
          <li>&ldquo;Our checkout fails. We use Stripe, Twilio and AWS. Is it us, or them?&rdquo;</li>
          <li>&ldquo;What incidents did GitHub report in the last 7 days?&rdquo;</li>
        </ul>
        <p>
          <A href={`${FEEDS_GH}/blob/main/docs/mcp.md`}>The connector&apos;s guide</A> lists its four tools and their limits.
        </p>
      </Section>
      <Section title="Common problems">
        <ul>
          <li>
            <strong>The state is &ldquo;unknown&rdquo;.</strong> We could not read that service&apos;s status page. Open the page itself. It is not a sign that the service is down.
          </li>
          <li>
            <strong>The service is down but shows no incident.</strong> statuswire repeats what the service reports, and it has not reported a problem yet.
          </li>
          <li>
            <strong>&ldquo;Too many requests&rdquo;.</strong> Wait 30 seconds and try again.
          </li>
        </ul>
      </Section>
    </DocPage>
  );
}
