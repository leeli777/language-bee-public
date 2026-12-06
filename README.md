# Language Bee

A lean, local-first Chrome extension for learning English with Netflix and YouTube.

**watch → bilingual subtitles → click a word → English definition → save with context → review**

Release: `v0.2.0` at `8e545f9` on `main`

## Current development: review and direct transcript interaction

The current development branch adds explicit pronunciation buttons, editable definitions/examples/notes, Next / Again review with resumable rounds, and local supplementation of older saved entries. Empty definitions remain pending instead of becoming answerless review cards. Unmarking preserves learning data; deletion uses a recoverable trash area.

The vocabulary interface uses Chinese action labels, separates current-round progress from currently due cards, and protects unsaved edits in an independent dialog. **数据管理** holds the default full-library JSON backup/restore (including recoverable trash and per-entry review state); CSV and Anki TSV sit under **其他导出格式** and export visible results only. Backups exclude preferences, assessment results and the current round queue.

The current repair candidate is `beta.16` (Chrome manifest `0.3.0.16`). Distribution and release remain paused pending the [beta.16 verification gates](docs/validation/beta16/README.md). Start with the offline [installation, update, privacy and recovery guide](docs/BETA_START.html). The store-format ZIP contains `manifest.json` at the ZIP root. The matching source ZIP includes the internal installation guide and source build instructions. End users do not need Node or a build step. Netflix remains experimental pending this candidate's real-page checks.

Settings provide three built-in skins (default **蜂蜜夜读**, plus **纸张日光** and **森林静读**) through shared semantic colors. Online dictionary and on-device subtitle translation start disabled. Kokoro pronunciation asks for one confirmation before downloading the model and selected voice, then plays automatically. Cached voices work offline. English-only mode never requests subtitle translation. Full JSON backups are validated before download and split at the existing 10 MB / 10,000-entry per-file limits; restore every part. CSV formula prefixes are neutralized and Anki HTML is escaped; neither replaces canonical JSON backups. See the [original audit](docs/RELEASE_READINESS_REVIEW-2026-10-29.md) for the issues that motivated these changes.

Developers use Node 24 LTS (`npm ci`), `npm test`, `npm run build`, `npm run typecheck:browser`, `npm run test:python` and `npm run test:browser` (first `npx playwright install chromium` on CI/Linux). `npm run package:beta` rebuilds and creates a local store-format ZIP and matching source ZIP; it does not publish. License and build details are in [SOURCE.md](SOURCE.md).

Transcript words open definitions, timestamps/row space seek, and right clicks mark words or whole sentences. Sparse phrase bars open phrase definitions or save on right click; secondary tools retain practice and manual phrase selection. Netflix now attempts the full subtitle resource for the active episode and labels live-only fallback explicitly. Full transcripts have been observed on real episodes, but availability is not guaranteed across all titles or languages. See the [approved scope](docs/EXECUTION_PROPOSAL-2026-10-09.md) and [current verification record](docs/LEARNING_FLOW_GATE-2026-10-09.md). Historical release descriptions below describe their original behavior.

## v0.2.0

The released v0.2.0 line adds a searchable, paginated **Transcript** panel, captured neighboring subtitle context, and manual **Select phrase** support in subtitles and transcript rows. Phrase selection stays inside one cue, requires 2–30 words, freezes the sentence/source/time while playback continues, and reuses the existing vocabulary, review, and export paths. Netflix lists captured subtitles as they arrive; it does not promise an unseen full transcript. Sentence translations are context support, not phrase definitions. See the [transcript](docs/TRANSCRIPT_GATE-v0.2-2026-09-19.md) and [manual phrase](docs/PHRASE_GATE-v0.2-2026-09-19.md) validation records.

Vocabulary also has **Back up all (JSON)** and **Restore JSON**. The backup contains the full library even when search is active and identifies the extension version. Restore accepts existing exports, validates the whole file, and adds missing keys only; it never overwrites existing entries or review progress. Limits are 10 MB and 10,000 entries. CSV/Anki exports still use the visible results. Backups contain vocabulary and context, not preferences or familiarity-test results.

The popup has separate YouTube/Netflix switches. Changing a switch reloads open pages on that site; disabled pages retain native subtitles and do not initialize Language Bee capture. This reload is intentional to remove page-level interception completely.

Earlier server-based translation behavior is documented in the historical [reliability checks](docs/RELIABILITY_GATE-v0.2-2026-09-19.md).

## Watching-first interaction

Normal viewing shows subtitles without persistent practice/phrase buttons. Click a word to pause and read a compact definition; close it or press Escape to continue if the video was playing beforehand. An already-paused video stays paused, and native playback/seek clears the lookup. More definitions and dictionary links expand on demand. Repetition and phrase collection are available from Transcript. See the [approved interaction and verification](docs/WATCHING_UX-2026-09-22.md).

## v0.3 development: single-cue listening

Branch `impl/v0.3-cue-listening` adds one-cue repetition with configurable waits, final pause, and English hide/reveal. It builds on the unreleased local phrase work. **The scoped browser gate passes:** 160 automated tests, build, and real YouTube/Netflix repetition, interruption, navigation and vocabulary smoke checks passed on `7b9969f`. GitHub CI was blocked by account billing/spending limits for that historical gate; the current `da4626d` [CI run](https://github.com/leeli777/language-bee/actions/runs/40819611996) passed. See the [validation record](docs/CUE_LISTENING_GATE-v0.3-2026-09-22.md). Auto-next, A/B looping, and recording remain deferred.

## v0.2.1 development: local phrase suggestions

Branch `impl/v0.2.1-local-phrases` adds conservative, entirely local suggestions for contiguous 2–5-token multi-word verbs from a packaged WordNet-derived lexicon. Suggestions appear for the active English cue and visible transcript rows, and open the existing phrase picker with the range preselected. The user must still press **Save phrase**; there is no automatic vocabulary write.

The detector is intentionally narrow: no cross-cue match, separable-particle reconstruction, general collocation mining, phrase definition, or AI call. The expanded 70-case quality fixture and the full automated suite pass locally. Internal punctuation blocks automatic matches; surrounding punctuation and line wrapping remain supported. Cue results use a 500-entry LRU cache. The original YouTube/Netflix UI gate passed on `07a9d68`; see the [hardening follow-up](docs/LOCAL_PHRASE_HARDENING-v0.2.1-2026-09-22.md) for current verification and remaining checks. See the [approved design](docs/superpowers/specs/2026-09-22-local-phrase-suggestions-design.md) and [implementation plan](docs/superpowers/plans/2026-09-22-local-phrase-suggestions.md).

## v0.1.0

The first version is deliberately small:

- Netflix + YouTube only
- English / Chinese / bilingual subtitle modes
- Previous / next / repeat subtitle shortcuts
- Playback speed and subtitle timing offset controls
- English-first word card with IPA, part of speech, definitions, and examples when available
- Local Princeton WordNet first display, with DictionaryAPI.dev and a 300 ms hedged Datamuse fallback for richer online results
- Optional Chinese helper meaning
- Quick links to Cambridge, Oxford Learner's Dictionaries, Longman, and Merriam-Webster
- User-defined dictionary URL template using `{word}`
- Lightweight vocabulary familiarity test based on ranked frequency bands
- Automatic subtle highlighting of words that are likely unfamiliar
- Right-click a subtitle word to instantly mark/unmark it as unfamiliar
- Local vocabulary book with exact subtitle context, title, URL, platform, and real video timestamp
- Search, delete, learning/mastered state
- Built-in due review with Again / Hard / Good / Easy scheduling
- JSON, CSV, and Anki-friendly TSV export
- No account, Language Bee cloud backend, telemetry, or required AI API

Documentation: [index](docs/README.md).

## Network requests and privacy

Vocabulary data, review state, and preferences stay local in the browser. See the [privacy notes](docs/PRIVACY.md) for platform caption requests, optional dictionary lookups, user-opened links, local translation and pronunciation model downloads.

Netflix and YouTube use available native caption tracks. When no Chinese track is available, optional whole-episode translation uses Chrome Translator in the viewing page.

## Install from source

```bash
npm install
npm run build
```

Then:

1. Open `chrome://extensions/`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the generated `dist/` folder.
5. Open Netflix or YouTube and refresh the video page.

Click the extension icon for subtitle/display controls. Use **Open vocabulary & review** for the word library, review queue, dictionary settings, and exports.

Keyboard shortcuts:

- `Alt + ←`: previous subtitle
- `Alt + →`: next subtitle
- `Alt + R`: repeat current subtitle
- `Alt + Space`: play/pause

## Historical validation

- Stable release: `v0.2.0` at `8e545f9`, with package and manifest version `0.2.0`.
- Post-merge local verification for v0.2.0: **21 test files / 80 tests passed**, plus TypeScript, production build, and diff checks.
- Current v0.2.1 development branch automated gate: **26 test files / 107 tests passed**, TypeScript + Vite build passed, diff check passed, and the packaged multi-word-verb asset is 34,989 bytes.
- v0.2.1 remains unreleased. Original real YouTube/Netflix checks passed on `07a9d68`; the current hardening follow-up records fresh checks separately.
- Latest GitHub Actions failure is an account billing/spending-limit pre-job block; no test/build step ran, so it is not treated as a code regression
- The historical v0.1 browser gate remains **PASS WITH DEFERRED NON-BLOCKING CHECKS**.

The historical v0.1 release decision and rationale are recorded in [the archived CP6 browser gate](docs/archive/CP6_BROWSER_GATE-2026-09-18.md). Historical smoke reports remain point-in-time evidence and may show CP6 as open before the final release decision.

External review with v0.1.1 hardening suggestions: [archived review](docs/archive/REVIEW-v0.1-2026-09-19.md).
The v0.1.1 implementation response is tracked in the [archived hardening record](docs/archive/HARDENING-v0.1.1-2026-09-19.md); it passed the focused browser retest and was merged through PR #2. Historical release records remain point-in-time evidence.

See [the roadmap](docs/ROADMAP.md) and [implementation ledger](docs/IMPLEMENTATION_LEDGER.md). The original v0.1 [plan](docs/archive/PLAN-v0.1.md) and [smoke test](docs/archive/SMOKE_TEST-v0.1.md) are archived point-in-time records.

## Upstream reuse

Language Bee reuses/adapts MIT-licensed work from DualSubs and references useful ideas from DeepHear. Attribution and retained notices are in `THIRD_PARTY_NOTICES.md` and `licenses/`.


Future AI context assistance remains unimplemented and must default off with empty provider configuration. Before its first request, explain the selected provider and that only the selected word plus previous/current/next subtitle text are sent—not URL, title, timestamps or profile data. AI output must remain distinct from dictionary entries; failures must preserve the normal dictionary flow. Tokens must never be committed or bundled.
