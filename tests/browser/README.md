# Isolated browser acceptance

Run `npx vite --config tests/browser/vite.config.ts`, then open
`http://127.0.0.1:4179/tests/browser/index.html` in Chrome.

This renders the production VocabularyPage, speech cache/player and storage
functions. IndexedDB belongs to this independent HTTP origin. It never reads
installed-extension storage, intercepts a real extension page, or contacts the
speech helper. Chrome runtime messaging is a small test bridge; audio responses
are five-second silent WAVs. The visible audit observes native audio events.
This verifies browser components and database behavior, **not** extension routing,
real voice quality, online latency, or OS file-picker integration.

1. Create the two synthetic entries. Select the first learning context, reload,
   and check its sentence, source time and selection persist.
2. Enter Review. Audit must request the current word followed by the next word,
   with no `audio: playing` until an explicit pronunciation click.
3. Reveal and Next. Play the next word: no second request for that word should
   appear. Leave the card during playback: `audio: emptied` must appear.
4. Create the same entries again. Expect imported 0 / skipped 2; the visible
   review state, personal note and preferred context must remain unchanged.
   This button exercises production import/storage directly, not file input.
5. Reload to clear the document audio cache. Hold speech responses, enter Review,
   click pronunciation, cancel, then release. No playing event should appear.
   Repeat with leaving the card instead of canceling.
6. The actual Restore JSON control can consume `fixtures.json` where browser
   file upload is permitted. The automated backup-page test separately exercises
   that control with production import/storage, including invalid-file rejection.

Data persists on this origin; the seed button is deliberately additive. For a
fresh run, choose another local port. Do not reset personal extension data.
Typecheck with `npx tsc --noEmit -p tests/browser/tsconfig.json`.

## Vocabulary UX regression

`vocabulary-smoke.mjs` launches its own isolated headless Chrome and closes it on
completion. With the fixture server on port 4181, run it with the same
`PLAYWRIGHT_MODULE`, `FIXTURE_ORIGIN` and `SMOKE_OUTPUT` options described below.
It covers empty/search states, native modal draft protection and save failure,
near-card undo and trash restore, actual browser downloads and file-input
uploads, filtered CSV/Anki vs full JSON, duplicate/invalid/new-library restore,
Again → Good → Again and reload/resume, simulated speech error/retry, and 26
mixed entries at 1440/900/420/360px. It writes a JSON report and synthetic
screenshots. Downloads are inspected in a task-owned temporary directory and
removed afterward. It does not automate the OS file-picker dialog or attach to
the installed extension. The speech failure/save failure controls affect only
this fixture bridge.

## Watching layout

Open `/tests/browser/watch.html` on the same server for production App,
TranscriptPanel, SubtitleOverlay and YouTube positioning with a simulated player.
The fixture has 170 bilingual long cues, normal/theater/fullscreen layouts,
caption mode, empty transcript and dictionary response controls. Its media state,
captions and dictionary responses are synthetic; speech is disabled. It never
reads installed-extension storage or verifies platform capture/native playback.

Check scrolling/offscreen hiding, responsive widths, native-control entry,
search/paging/manual scrolling and follow recovery, help reopening, lookup
placement and close/Escape, and loading/empty/error/long definitions. Use real
YouTube separately for native controls, caption capture and pause/seek semantics.

`/tests/browser/popup.html` renders the production popup with synthetic settings
and count, including keyboard-operable font/timing sliders. For a repeatable
headless Chrome pass, run `node tests/browser/watch-smoke.mjs` with Playwright
available. `PLAYWRIGHT_MODULE` can point to a preinstalled Playwright `index.mjs`;
`FIXTURE_ORIGIN` selects the local server and `SMOKE_OUTPUT` selects the output
folder. The script launches and closes its own isolated Chrome process; it never
attaches to a personal profile. Fullscreen uses requestFullscreen/exitFullscreen;
native Escape and actual extension popup routing remain real-page checks.
