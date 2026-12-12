---
status: accepted
date: 2026-11-30
decision-makers: agent
governs:
  - src/user-requests.ts
supersedes: 2026-11-10-one-ask-card-per-form-through-a-runtime-patch
---

# One ask card per form, from omp's form frame

In the context of moving to omp 19.3.0, facing an RPC mode that now sends the `ask` tool's HTML form whole as one `form` frame and takes the answer as form `data`, we chose to parse that frame in the server with omp's own `tools/html-form` modules and show it as the existing ask card, over keeping the rpc-ask-form runtime patch and over a new form card in the page, to keep one card per `ask` call with no patch to carry, accepting that the server now builds omp's form data itself.

## Context

omp 19.3.0's RPC mode gives its UI context a `formDialog` that sends `{ method: "form", html }` with no opt-in, and `parseFormDialogResponse` in `modes/rpc/rpc-mode.ts` checks the answer: every key must name a field or a hidden input, a choice field carries one string or an array of option values, and a text field carries a string, or a number for number inputs.
The 19.0.0 patch, which turned the form into an `ask` frame inside omp, no longer applies, and without it a dashboard session waited on a frame the server ignored.

## Options considered

- Parse the `form` frame in the server: `parseHtmlForm` and `fieldQuestions` give one question per named field, and `defaultFormData`, `choiceValue`, and `textValue` build the `data` from the card's answers. Chosen.
- Port the patch again: a seventh runtime patch to apply and rebuild after each omp upgrade, for behavior omp now has a frame for.
- A form card in the page that draws the HTML: a second question card to keep in step with omp's form rules.

## Consequences

`parseRpcRequest` in `src/user-requests.ts` reads a `form` frame as an `ask` request and keeps the parsed form with it, so `rpcResponse` answers with `data`.
A text field is a question with no options; a blank answer keeps its default, which the question shows.
Each question carries the form text around it under its first line, from omp's `fieldContexts`, so text the page cannot draw is still read, and the local pictures placed by the same rule, which the card shows as thumbnails through `GET /api/media`; web and inline pictures stay out, since the page never fetches an address an agent wrote.
Each named `<booldeck>` card is a question with its two sides after the fields, answered `true` or `false`, and a form with nothing to answer asks one Continue question, so omp's answer never waits on a request the card cannot show.
Two options with the same label are told apart by their value.
omp does not enforce `required` or `pattern` on RPC answers, and neither does the card.

## Confirmation

`reads an ask tool form as one ask request, a question per named field, and answers with the form's data` in `src/user-requests.test.ts`.

## Revisit when

omp's `form` frame or its form data changes shape, or the page needs a form control the ask card cannot show, such as an image.
