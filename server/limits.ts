// Every limit and lifetime the accounts server uses, in one place. Windows and lifetimes are in seconds.
// The numbers for sign-in emails come from docs/accounts-threats.md; they are a starting guess, not measured.
export const LIMITS = {
  // Sign-in emails, counted when one is asked for, before anything is sent.
  signInEmailsPerAddress: { max: 5, window: 15 * 60 },
  signInEmailsPerIp: { max: 20, window: 60 * 60 },
  // Every email this install sends in a day. EMAIL_DAILY_BUDGET replaces the number.
  emailsPerDay: { max: 200, window: 24 * 60 * 60 },
  // The day's hard ceiling on every email, as a multiple of the budget. Once the budget is spent, people with an
  // account still get links, up to this; nothing goes out past it. EMAIL_DAILY_CEILING replaces the result.
  emailCeilingTimesBudget: 3,
  // Presses of "Continue" on the sign-in link page, and setup code tries, per IP.
  linkConfirmsPerIp: { max: 30, window: 60 * 60 },
  // The link page asking which address its link is for, per IP. Counted apart from the presses, so a busy office on
  // one address gets 30 sign-ins an hour, not half that.
  linkLookupsPerIp: { max: 30, window: 60 * 60 },
  // The largest request body any /api route reads, in bytes. A bigger one is refused (413) before it is read.
  requestBodyBytes: 64 * 1024,
  // Every request to /api/auth/*, per IP and path (Better Auth's own limiter, kept in our counter table).
  authRequestsPerIp: { max: 100, window: 10 },
  // How long a sign-in link works. It works once.
  signInLinkSeconds: 5 * 60,
  // Deleting an account or an organization, handing one over, and connecting or disconnecting Google or GitHub need a
  // sign-in at least this recent.
  freshSignInSeconds: 5 * 60,
  // Expired rows (sign-in links, setup codes, sessions, old counter windows) are deleted at most this often, by the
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
