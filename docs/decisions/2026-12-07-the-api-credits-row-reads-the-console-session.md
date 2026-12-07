---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - src/console-credits.ts
supersedes:
  - 2026-11-05-api-credits-balance-comes-from-the-console-session
  - 2026-11-07-api-credits-row-shows-prepaid-balance-without-a-grant
---

# The API credits row reads the Console session, the grant first, else the prepaid balance

In the context of the API credits row, facing an individual account whose API key cannot read billing and a Console that reports no grant once it is gone, we chose to read the Claude Console session from Firefox or Zen and show dollars spent of the promotional grant when there is one, else the prepaid dollars left, over an Admin API key, which individual accounts cannot have, and over leaving the row as the name, accepting an undocumented billing endpoint, an amount in cents inferred from its sibling fields, and no reading of Chrome's encrypted cookies.

## Consequences

- `creditBalanceOf` in `src/console-credits.ts` takes the first organization with a grant; with none, the first one's prepaid `amount`, in US cents.
- The prepaid balance shows as `$X left`, never below `$0.00`, and the footer turns red at or below zero.
- A Console answer in another currency, without `amount`, or no Console session leaves the row as the name.
- The server sends the session cookie only to `platform.claude.com` and does not store it; plan notices and continues ignore the row.

## Confirmation

`src/console-credits.test.ts` checks the grant math, which organization and cookie are chosen, the cents, and another currency.

## Revisit when

Anthropic documents a balance call an individual account's API key can make, or the row and the Console's billing page differ.
