# License and corresponding source

Language Bee's application code is provided under GPL-3.0-or-later, without warranty; see `LICENSE`. Third-party code, dictionaries and frequency data retain the terms in `THIRD_PARTY_NOTICES.md` and `licenses/`.

Every authorized private binary handoff must include the **matching source ZIP**. For public distribution, the corresponding-source arrangement for the GPL release is the public repository named below (decided by the copyright holder on 2026-12-06; the main repository remains private). The local verification record names and hashes the paired ZIPs, and `SOURCE_BUILD_INFO.json` in the source ZIP identifies the exact source commit.

**Public corresponding-source URL:** https://github.com/leeli777/language-bee-public — the corresponding source for publicly distributed versions is published in that public repository and its release assets, no sign-in required.

Local packaging alone does not publish a release. The copyright holder decided on 2026-12-06 that the main repository stays private and the corresponding source is published in the separate public repository named above.

## Build the application

1. Extract `language-bee-<version>-source.zip`, enter `language-bee/`.
2. Install Node 24 LTS and run `npm ci` using the included lockfile.
3. Run `npm test`, `npm run typecheck:browser`, `npm run test:python`, then `npm run build`.
4. Load `dist/` through Chrome's extensions page, developer mode. Chrome 116+ is required; current Chrome on Mac is the initial invitation test target.

The source ZIP includes application sources, build scripts, tests, assets and lockfile. `npm ci` obtains build dependencies from npm using their locked versions and integrity checks. The tokenizer is included. The extension downloads the pinned Kokoro weights and selected voice on demand after consent and checks their SHA-256 before caching them. The source ZIP includes the Misaki lexicons, ONNX G2P weights and decoder metadata. See the third-party notices for versions and build provenance.

`npm run test:extension` and `npm run test:browser` use synthetic learning and video fixtures. Real-player checks cover platform compatibility and subtitle display.

## Build the store-format package locally

From a clean Git checkout with verified changes committed, run `npm run package:beta`. It rebuilds the extension and emits the store-format ZIP and corresponding-source ZIP under `artifacts/`, retaining third-party notices and recording source file checksums. It excludes personal settings, ignored local state, browsing records and credentials. Keep both ZIPs together when distribution is later authorized.

Run `python3 scripts/verify_beta.py artifacts/language-bee-<version>-store.zip` to check the pair: source file checksums, matching version, required editable source, licenses, release permissions and absence of legacy models/helper ports. Installed and compressed sizes are reported separately. Verification never uploads a package.
