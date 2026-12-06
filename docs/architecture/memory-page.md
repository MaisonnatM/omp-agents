# Memory page

The Memory module, id `memory`, gathers what the user and the agents remember: omp memory, each workspace repository's project memory, and the user's bookmarks from Zen and x.com.

## Bookmarks

It reads Zen's bookmarks and its x.com sign-in again only when the database or its `-wal` file changed size or modification time, so a page that polls does not copy the databases at each read.

## The X sync

A `GET` never syncs; the page asks for a sync.
A sync already under way is the one a second request waits on.
The page loads the images straight from X, so its Content Security Policy in `web/index.html` allows `https://pbs.twimg.com` in `img-src`.
X refuses `video.twimg.com` to a player whose page sends another site as `Referer`, and a `<video>` cannot drop it, so the player loads each MP4 through `GET /api/bookmarks/x-video?url=<MP4>`, in `src/bookmarks/x-video.ts`, which relays the player's `Range` to `video.twimg.com` only and answers X's bytes and range headers.
It takes the media key as `?key=` like the other media routes, and `media-src` stays `'self'`.
A post whose `lang` is English, missing, or one of X's codes for no language (`und`, `zxx`, `qme`, `qam`, `qct`, `qht`, `qst`) keeps `null`.
A post the last sync translated keeps that translation while its text is the same; the others go, four at a time, to Google Translate's keyless web endpoint, `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=<text>`, whose first list's segments joined are the English.
So the text of each post not yet translated leaves the machine for Google at a sync, and never at a read.
A translation Google refuses, answers in another shape, or answers as the text was, as for a post X took for another language, stays `null` and never fails the sync; the next sync asks again.

## The `bookmarks` tool

The tool says when Zen's profile is missing or the X bookmarks were never synced, so an agent does not read an empty answer as no bookmark.
