---
name: tldr
description: Give a TL;DR of the last reply or the session in ASD-STE100 Simplified Technical French.
disable-model-invocation: true
---

Give me a TL;DR in ASD-STE100 Simplified Technical French.

Summarize your last reply. If the user names a target (the session, a PR, a file), summarize that instead. Write only the TL;DR, in French, with these ASD-STE100 rules:

- **One idea per sentence.** At most 20 words per sentence. At most 6 sentences per paragraph.
- **Active voice, present tense.** Use the indicative. Use the past tense only for work that is done. Use the imperative for an action the reader must do.
- **One word, one meaning.** Use the same word for the same thing in every sentence. Use common French words. Keep technical names, file names and identifiers as they are, in backticks.
- **Clear subject.** Name the subject in each sentence. Use a pronoun only when its referent is in the same sentence.
- **Lists for steps and items.** Use a numbered list for steps in order and a bullet list for items.
- **Facts only.** Write what changed, what works, what fails, and what the reader must do. Write each number with its unit.

Shape:

1. One bold sentence: the result.
2. Three to five bullets: the important facts.
3. One line `**À faire :**` when the reader must act. Omit it when there is nothing to do.
