# Dictation

The composer's microphone turns speech into text at the saved selection, and nothing sends it.
It reuses omp's own dictation, so the settings, the models, and the recorder are omp's.

## Where it records

The server records, not the page.
The bridge starts the recorder and reports `listening`, `preview`, `transcribing`, and `end` events, which `src/server/dictation.ts` sends the page as `dictation` messages under the page's capture id.
Where the directory's `stt` settings keep dictation off, `startDictation` opens no microphone: it sends an `off` event with the settings, then its `end`, so the page needs no settings read before a start.
The microphone is the one of the computer that runs the dashboard, which in the desktop app is the user's own.

## One capture

`Dictation` in `src/server/dictation.ts` holds one capture for the whole server, by the socket that started it.
A second `dictation-start` while one runs ends at once with the error that dictation is busy.
A socket's close disposes its capture, and the page marks it failed with "Lost the connection to the server.", keeping its last preview for **Use preview**.
A capture ends with no text when omp's endpointer in `stt/endpointer.ts` never hears a frame above its speech floor, so a microphone whose input level is low ends every capture as no speech, which the page's row explains.

## The page

The composer's selection is saved as the microphone is pressed, and the ended text replaces that range through `replaceInComposer` in `web/composer-drafts.ts`, in the mounted composer or in the kept draft.
While its capture runs, the composer is read-only and does not send, so the saved range still names the same text when the result lands.
