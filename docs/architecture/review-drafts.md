# Review drafts

A `switched` update relinks the reviewer to the session's new id, since a `/move` or a new session in the same process keeps the tool; `exited` forgets the instance.
`reviewPayload` turns a draft into the body of `POST /repos/{owner}/{repo}/pulls/{number}/reviews`: `commit_id` the draft's head, `event` from the verdict, a comment on the head side for each accepted finding on a line the diff shows, and the other accepted findings as Markdown list items after the summary, since GitHub refuses a comment on a line outside the diff.
`postRefusal` refuses a posted draft, a head that moved since the review, **Request changes** with no summary, and a draft with nothing accepted and no summary; the preview and the post both read the target fresh and run the same two functions, so the preview shows exactly what posts.
`post` posts through one `gh api` call (`ghRestPost` in `src/github.ts`) and saves `posted`.
Before it posts, it lists the pull request's reviews and takes one of the viewer's on the same commit, in the state the verdict makes, with the same body and the same comments by path and words, as the review already posted, so a retry after a lost answer marks the draft instead of posting twice; an empty reply review, which GitHub makes for each thread reply, never matches.
Two posts of one draft at once share one promise.
