import type { Metadata } from "next";
import { A, DocPage, FEEDS_GH, GH, Section } from "~/components/doc-page";

export const metadata: Metadata = { title: "Terms: statuswire", description: "The terms for using the hosted statuswire services." };

export default function Terms() {
  return (
    <DocPage title="Terms of service" lede="These terms cover the hosted statuswire services. If you use them, you agree to these terms." updated="26 December 2026">
      <Section title="The services">
        <p>statuswire is run by Aneesh Melkot. The hosted services are this site, the wall at app.statuswire.foo, the feed service at feeds.statuswire.foo, and the statuswire plugin and connector for AI assistants. They are free.</p>
      </Section>
      <Section title="What the information means">
        <p>statuswire repeats what other companies say on their own status pages. It does not test their services. Their pages can be late, wrong or incomplete, and we can fail to read them. Do not use statuswire as your only source for a decision where a mistake could cause harm or serious loss.</p>
      </Section>
      <Section title="Fair use">
        <ul>
          <li>Stay within the request limits, and do not try to get past them.</li>
          <li>Do not attack or overload the services, or use them to break the law.</li>
          <li>Send alerts only to webhook addresses that you are allowed to use.</li>
        </ul>
        <p>We can block use that breaks these rules.</p>
      </Section>
      <Section title="The code, names and logos">
        <p>
          The code is open source under the MIT license, for <A href={`${GH}/blob/main/LICENSE`}>the wall</A> and <A href={`${FEEDS_GH}/blob/main/LICENSE`}>the feed service</A>. That license, not these terms, covers copies you run yourself. Service names, logos and status text belong to their owners. statuswire is not affiliated with them.
        </p>
      </Section>
      <Section title="No warranty">
        <p>The services are provided as they are, with no warranty of any kind. They can change, stop or be unavailable at any time. As far as the law allows, we are not liable for any loss that comes from using them or from not being able to use them.</p>
      </Section>
      <Section title="Privacy and changes">
        <p>
          The <A href="/privacy">privacy policy</A> says what we collect. When these terms change, the date at the top changes. If you use the services after that, you accept the new terms. For a question, see <A href="/support">Support</A>.
        </p>
      </Section>
    </DocPage>
  );
}
