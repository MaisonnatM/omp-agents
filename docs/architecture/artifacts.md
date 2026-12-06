# Artifacts

The `artifact` tool saves HTML, Markdown, and SVG files for the user to reopen beside the conversation.
Its successful tool result's `details` is the artifact version record.

The tool checks containment after symlink resolution, a supported extension, non-empty UTF-8 bytes of at most 2 MiB, and an SVG root tag for SVG files.
Subagents neither receive its tool schema nor save artifacts through it.

Before returning the record, the tool writes `<artifacts dir>/artifact-versions/<sha256>.<kind>` through a temporary file and rename.
Equal bytes of the same kind share one copy, and later edits to the source file cannot change an earlier version.
The kit cannot import the dashboard's shared module, so `templates/omp/extensions.test.ts` saves every supported source extension and checks its details with the shared parser.
The desktop bundle copies the whole kit `agent/` directory, including this extension.

## Capability URLs

`GET /api/artifact-link?session=<id>&version=<sha256>.<kind>` requires the bearer token and returns `{ url }`.
The returned `/api/artifact` URL carries a deterministic HMAC capability derived from the server token and the exact session and version.
It opens no other session or version, discloses no bearer token, and survives a server restart with the same token.

`SERVED` in `src/server/artifact-routes.ts` holds each kind's content type and sandbox CSP.
A malformed session or version returns 400 before any capability check.
A missing or wrong capability returns 403, even when the request carries a bearer token.
With `&frame=1`, which only the Artifacts tab's frame sends, the route appends `FRAME_BRIDGE` to an HTML version: a click on an inline `data:image/` image that no link or button holds and no handler cancelled posts the page's inline images and the clicked one's place to the parent as `ARTIFACT_IMAGES_MESSAGE`.
The capability does not cover `frame`, so the same link serves the saved bytes untouched to **Download** and **Open in browser**.

## Session lifecycle

omp 18.18.6 does not prune individual files in `artifact-versions/`.
Its session deletion removes the whole artifacts directory, and archive or move operations carry the directory as a whole.
`PrivateSessions.purge` deletes the private session's whole directory, so artifact copies need no separate purge step.

The dashboard's fork calls omp's RPC `branch`, which keeps tool results but does not set `copyArtifacts`.
When a version is absent from the fork's own folder, the route follows the native session header's `parentSession`, as an absolute session path or a session id, for at most eight session files.
Content-addressed names let the route serve the ancestor's identical copy without writing another copy or changing the fork path.
If an ancestor is deleted before its fork, an inherited version whose copy existed only there becomes unavailable.
