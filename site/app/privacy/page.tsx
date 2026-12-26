import type { Metadata } from "next";
import { A, DocPage, FEEDS_GH, GH, Section } from "~/components/doc-page";

export const metadata: Metadata = { title: "Privacy: statuswire", description: "What the hosted statuswire services collect, why, who receives it and how long it is kept." };

// The short form of TRUST.md in both repos. When one of those changes what is read, stored or sent, change this too.
export default function Privacy() {
  return (
    <DocPage title="Privacy" lede="statuswire works without an account. It has no ads and sells no data." updated="26 December 2026">
      <Section title="What this covers">
        <p>
          statuswire is run by Aneesh Melkot. This policy covers the services they host: this site, the wall at app.statuswire.foo, the feed service at feeds.statuswire.foo, and the statuswire plugin and connector for AI assistants. A copy that somebody else runs is their
          responsibility.
        </p>
      </Section>
      <Section title="AI assistants: the plugin and the connector">
        <ul>
          <li>
            <strong>Received:</strong> the question your assistant sends, which is a service&apos;s name or id, a list of ids, or a number of days. The service does not ask for your conversation, your name or your files.
          </li>
          <li>
            <strong>Used for:</strong> the answer to that question. The question is not stored.
          </li>
          <li>
            <strong>Kept:</strong> daily totals of which tools are called, how the calls ended and which services in our catalogue they were about. The totals do not say who asked, and are kept with no time limit.
          </li>
        </ul>
        <p>The company that makes your assistant has its own privacy policy for your conversation.</p>
      </Section>
      <Section title="The statuswire command">
        <p>It sends the names of the services you ask about, how far to look back, and whether it runs in CI. The names are not stored with anything about you. We keep daily totals by service, and separate daily totals by country, with no time limit.</p>
      </Section>
      <Section title="The wall">
        <ul>
          <li>
            <strong>Without an account,</strong> your walls stay in your browser. Your browser reads each service&apos;s status page itself, so that service sees your IP address, as with any visit. Your browser also asks our feed service for states and logos.
          </li>
          <li>
            <strong>With an account,</strong> we store your email address, your name if you give one, how you sign in, your sign-ins, your organizations and their walls. New accounts are by invitation only. If somebody invites you, we store your email address for the invitation, which works for 7 days each time it is sent.
          </li>
          <li>
            <strong>Cookies</strong> are set only when you sign in: one keeps you signed in for 7 days, and two last 5 minutes while you sign in.
          </li>
        </ul>
      </Section>
      <Section title="Alerts">
        <p>If you add an alert, we store the webhook address in encrypted form, the services you picked and, for Slack, the channel&apos;s name. We also store a short value worked out from your network, which cannot name your IP address. We keep these until you delete the alert, or for 90 days after it is paused. Records of sent alerts are kept for 30 days.</p>
      </Section>
      <Section title="IP addresses, logs and page views">
        <ul>
          <li>Your IP address is used to limit how many requests one address can make. Our code does not write it to a log or store it in readable form. For sign-in limits, a scrambled form is kept for about two days.</li>
          <li>Our log lines hold errors and counts. They are kept for 7 days.</li>
          <li>This site and the wall count page views with GoatCounter, without cookies. It receives the page&apos;s address, the page you came from, your screen width, your IP address and your browser details. It holds the IP address in memory for up to 8 hours.</li>
        </ul>
      </Section>
      <Section title="Who receives data">
        <ul>
          <li>Cloudflare hosts the services and their databases.</li>
          <li>Amazon SES sends sign-in and invitation emails.</li>
          <li>GoatCounter counts page views.</li>
          <li>Google or GitHub, only if you sign in with them. Slack, Discord or your own webhook address, only if you add an alert.</li>
        </ul>
        <p>We share data with nobody else, unless the law requires it.</p>
      </Section>
      <Section title="Your choices">
        <ul>
          <li>Remove the plugin or connector in your assistant&apos;s settings. Nothing about you is left to delete.</li>
          <li>Delete an alert on the Alerts page, or with the stop link in any alert.</li>
          <li>Delete your account in Settings. Database backups can hold deleted data for up to 30 more days.</li>
          <li>Clear the site&apos;s data in your browser to remove walls kept there.</li>
          <li>
            <A href={`${GH}#quick-start`}>Run your own copy</A>, and none of this reaches us.
          </li>
        </ul>
      </Section>
      <Section title="Questions and changes">
        <p>
          For a question, see <A href="/support">Support</A>. When this policy changes, the date at the top changes, and the old text stays in the project&apos;s public history. Every detail, down to the database tables, is in the trust pages for <A href={`${GH}/blob/main/TRUST.md`}>the wall</A> and{" "}
          <A href={`${FEEDS_GH}/blob/main/TRUST.md`}>the feed service</A>.
        </p>
      </Section>
    </DocPage>
  );
}
