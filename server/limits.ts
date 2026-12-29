// Every limit and lifetime the accounts server uses, in one place. Windows and lifetimes are in seconds.
// The numbers for sign-in emails come from docs/accounts-threats.md; they are a starting guess, not measured.
export const LIMITS = {
  // Sign-in emails, counted when one is asked for, before anything is sent.
  signInEmailsPerAddress: { max: 5, window: 15 * 60 },
  signInEmailsPerIp: { max: 20, window: 60 * 60 },
  // To one address in a day. With the tries below it is what bounds guessing: 60 tries a day at one in a million each.
  signInEmailsPerAddressPerDay: { max: 20, window: 24 * 60 * 60 },
  // Every email this install sends in a day. EMAIL_DAILY_BUDGET replaces the number.
  emailsPerDay: { max: 200, window: 24 * 60 * 60 },
  // The day's hard ceiling on every email, as a multiple of the budget. Once the budget is spent, people with an
  // account still get codes, up to this; nothing goes out past it. EMAIL_DAILY_CEILING replaces the result.
  emailCeilingTimesBudget: 3,
  // Sign-in codes and setup codes typed in, right or wrong, per IP.
  codeChecksPerIp: { max: 30, window: 60 * 60 },
  // Tries at one sign-in code, the right one included. After the last wrong one the code is dead.
  triesPerCode: 3,
  // The invitation page asking what its link is for, per IP.
  invitationLooksPerIp: { max: 30, window: 60 * 60 },
  // The largest request body any /api route reads, in bytes. A bigger one is refused (413) before it is read.
  requestBodyBytes: 64 * 1024,
  // Every request to /api/auth/*, per IP and path (Better Auth's own limiter, kept in our counter table).
  authRequestsPerIp: { max: 100, window: 10 },
  // How long a sign-in code works, and the cookie that ties it to the browser that asked. It works once.
  signInCodeSeconds: 5 * 60,
  // Deleting an account or an organization, handing one over, and connecting or disconnecting Google or GitHub need a
  // sign-in at least this recent.
  freshSignInSeconds: 5 * 60,
  // Expired rows (sign-in codes, setup codes, sessions, old counter windows) are deleted at most this often, by the
  // first limited request after it.
  sweepSeconds: 10 * 60,
  // How long a setup code printed at start works, if no admin claims it.
  setupCodeSeconds: 24 * 60 * 60,
  // The longest organization name, and the longest person's name, in Unicode code points (what [...name].length
  // counts; an emoji or an accented letter typed as one character is one), after cleaning.
  orgNameMax: 100,
  personNameMax: 100,
  // Organizations one person may be the Owner of, the personal one included. Being handed one counts too.
  organizationsOwned: 5,
  // How long an invitation works. It works once. Sending it again starts the time over, with a new link.
  invitationSeconds: 7 * 24 * 60 * 60,
  // Invitations an organization can have waiting at one time.
  invitationsWaiting: 50,
  // Walls an organization can keep.
  wallsPerOrganization: 50,
  // Requests that made walls, remembered for each organization so that one sent twice makes one wall. The newest stay.
  wallRequests: 1000,
  // The longest wall name, in code points. A longer one is cut (wall-routes.ts).
  wallNameMax: 100,
  // What one wall can hold: services from the catalogue (1,062 when this was written), pasted feeds, chosen parts over
  // all its services, the characters in one part, name or category and in one address, and the bytes of all of it as
  // JSON. The last is the one a real wall would meet: every service there is, in an order of its own, takes about 23 KB. It
  // also bounds the list of walls, which holds them all: 50 of 32 KB.
  wall: { services: 1500, feeds: 50, parts: 1000, textLength: 500, addressLength: 2048, bytes: 32 * 1024 },
  // Invitation emails (sending one again counts) in a day: sent by one person, sent for one organization, and sent to
  // one address by anyone.
  invitationsPerPerson: { max: 20, window: 24 * 60 * 60 },
  invitationsPerOrganization: { max: 20, window: 24 * 60 * 60 },
  invitationsPerAddress: { max: 3, window: 24 * 60 * 60 },
  // The part of the day's email budget invitations may use, all together, rounded down (none, for a budget under 4).
  // The rest is always left for sign-in emails.
  invitationsShareOfBudget: 0.25,
} as const;

export type Rule = { max: number; window: number };

// The address limits count per. IPv4 addresses one by one; IPv6 by /64, since one home or server usually holds a whole
// /64 and could otherwise use a new address for each request.
export function limitAddress(raw: string): string {
  const a = raw.trim().replace(/%.*$/, "").replace(/^\[|\]$/g, "");
  if (!a.includes(":")) return a || "unknown";
  const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return mapped[1];
  const [head, tail] = a.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => (parseInt(g, 16) || 0).toString(16))
    .join(":")}::/64`;
}
