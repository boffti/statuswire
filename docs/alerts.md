# Alerts

The Alerts page (`/alerts`, or the bell on the wall) posts one message to Slack, Discord or any HTTPS webhook when a vendor you pick opens, updates or resolves an incident. It needs no account.

## Add one

1. Pick a wall, and untick any services you do not want. An alert covers a whole service, even where the wall counts only some of its parts.
2. Press **Add to Slack** or **Add to Discord** and choose a channel on their own page, or paste a webhook address.
3. The feed service sends a test message, and keeps the alert only if it arrives.

A pasted address that is not Slack or Discord gets signed JSON ([Standard Webhooks](https://www.standardwebhooks.com)), with a `whsec_` secret shown once.

## Change or stop one

Each alert's key is kept in this browser. The page lists your alerts with their last message, any pause and why, and offers **Send test**, **Match this wall** (when the wall's services have changed) and **Delete**.

Every alert message ends with a stop link that works from any browser.

## On your own copy

Alerts are sent by the feed service, so the page needs [`NEXT_PUBLIC_FEEDS_URL`](settings.md#a-feed-service). Without it, or when that feed service has alerts off, the page says so and shows no form.

Add to Slack and Add to Discord appear only when the feed service has its own Slack or Discord app set up, with the app's redirect address set to this dashboard's `/alerts`. [Run statuswire yourself](self-host.md#alerts) has the settings.

What each message holds, the limits and the API are in [statuswire-feeds](https://github.com/boffti/statuswire-feeds/blob/main/docs/alerts.md). [TRUST.md](../TRUST.md) says what the page stores and sends.
