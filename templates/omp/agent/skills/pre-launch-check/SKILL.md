---
name: pre-launch-check
description: Try to break a product before it launches, then check it against the law where it runs. Use before a launch, a first paying customer, or opening sign-ups to the public.
---

# Pre-launch check

Agents build the flow that works; users and attackers find the ones that don't.
Before a launch, four read-only subagents attack the product, one area each, and a fifth checks it against the law.

## Steps

1. Spawn five read-only subagents, one per area below, each told to report findings and edit nothing.
   Give each the product's local address, a test account, the repository path, and its area's questions.
   Each finding names what it tried, what happened, the file or service behind it, and a severity: blocks launch, fix soon, or note.
2. Merge the findings, drop duplicates, and rank them by severity.
3. Show the ranked list and wait for the user's go before fixing anything.
4. Fix the approved findings, then run the attack that found each one again and see it fail.

## Areas

Security:
- Do the shipped frontend bundle or the git history hold a secret key?
- Called directly, signed out or as another user, does each API refuse?
- Does the server accept a changed price, quantity, role, or owner id in a request?
- Is there a rate limit per user and per address on sign-in, sign-up, and anything that sends email or costs money?
- Does a script hidden in rich text, Markdown, or an uploaded file run when another account opens it?

Data:
- Does a page still open with 10,000 records?
- Does a 200-character name with emoji break the layout or the database?
- Does the same email in other capitals make a second account?
- Does an empty or half-filled form leave a blank record?

Flows:
- Does the same order sent twice at once, or the same payment webhook replayed, make two orders?
- Does refreshing or going back in the middle of a payment or a sign-up leave it half done?
- Does a session that expires mid-form lose what the user typed?
- Does every email the product sends arrive, with working links?

Environment:
- Do production settings differ from local ones in a way the code assumes, such as a missing variable or a different URL?
- Are errors logged somewhere someone will see them, without secrets or personal data in them?
- Are backups on, and has one been restored?

Law, for where the product sells and who it sells to, citing current official sources and never quoting a penalty from memory:
- Personal data: what is collected, the legal basis, the privacy notice, and how a user gets or deletes their data (the GDPR in the EU; the CNIL's guidance in France).
- Cookies and trackers, including fonts or scripts loaded from third-party servers before consent.
- Session replay or analytics that records what visitors type.
- Marketing email: consent, an unsubscribe link, and the sender's identity.
- Subscriptions: the price, how often it renews, and how to cancel, shown next to the button that subscribes; the required legal notices on the site (mentions légales and CGV in France).
- User uploads: who answers a takedown request, and how.
