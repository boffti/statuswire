# Security policy

## Report a problem privately

Please do not open a public issue for a security problem.

Use GitHub's private vulnerability reporting for this repo:

1. Open the repo's **Security** tab. On current GitHub it may be named "Security and quality".
2. Choose **Report a vulnerability**.
3. Fill in the form. Say what you found, how to reproduce it, and what harm it could do.

Only the maintainers see the report. No email address is needed, and none is published.

This works once the repo is public and private reporting is switched on. Until then there is no public way to report. The repo is private today. If you have access and cannot use the form, ask the maintainers in a private channel you already have.

## What we will do

- We will acknowledge a report within 7 days.
- We will tell you whether we think it is a real problem, and keep you updated.
- We will fix real problems in the open, with a GitHub security advisory, and credit you if you want that.
- There is no bug bounty. statuswire is free and funded by donations only.

## What counts

Reports about these are welcome:

- The relay at `/api/feed`. For example a way to make it reach a private network, read an oversized response, or act as a general proxy.
- Cross-site scripting, or any way a vendor's feed text can run code on the wall.
- Anything that makes the dashboard send data it says it does not send. See [TRUST.md](TRUST.md).
- Release or build problems. For example a release file that does not verify, or a workflow that can be abused.

Not in scope: a vendor's status page being wrong, slow or down, and findings that need a changed browser or a stolen device.

## Supported versions

statuswire is at version 0.1 and has no stable releases yet. Fixes go to the `main` branch and to the latest release.

## Verifying what you download

Releases carry a signed build record and a software bill of materials. [TRUST.md](TRUST.md#verifying-a-release) has the command to check them.

The release and Scorecard workflows in `.github/workflows` pin every action to a full commit hash, keep credentials out of the checkout, and give each job only the permissions it needs.
