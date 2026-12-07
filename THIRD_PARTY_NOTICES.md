# Third-Party Notices

Language Bee's application code is licensed under GPL-3.0-or-later (see `LICENSE`). The repository may remain private; recipients of distributed binaries must receive the matching source package and license materials described in `SOURCE.md`. Separately licensed data and upstream components retain their notices and terms below.

## DualSubs

Project: DualOrb/DualSubs
Source: https://github.com/DualOrb/DualSubs
License: MIT

Copyright (c) 2024 Nicholas Rose

DualSubs permits use, copy, modification, merge, publication, distribution, sublicensing, and sale under the MIT License, provided its copyright and permission notice are retained.

The upstream MIT license text is preserved in `third-party/licenses/DualSubs-MIT.txt`.

## DeepHear

Project: lilong7676/deephear
Source: https://github.com/lilong7676/deephear
Upstream README states: MIT.

Language Bee may reuse selected implementation patterns or code for the personal-learning workflow. Attribution is retained here. Before any public redistribution, re-check the upstream repository's current license files and notices.

## LexiLoop

Project: leeli777/lexiloop
Source: https://github.com/leeli777/lexiloop
Owner-controlled prior project used as an internal reference for dictionary normalization, vocabulary storage, and UX lessons. Language Bee intentionally does not import LexiLoop's large vocabulary assessment/prediction subsystem.

## Datamuse API

Service: https://www.datamuse.com/api/

Language Bee uses Datamuse as a fallback English definition and pronunciation source when DictionaryAPI.dev is unavailable. Datamuse's definitions come from Wiktionary and WordNet. No Datamuse code is copied into this repository. Checked 2026-10-29: the official page currently gives conflicting transition dates: its opening announcement says February 1, 2027, while Usage limits says January 1, 2027. Reconfirm access and key requirements with Datamuse before public release or continued use in 2027. Do not embed a shared secret key in the extension.

## Princeton WordNet

Project: Princeton University WordNet 3.1 database
Source package: https://github.com/moos/wordnet-db
License: Princeton University WordNet license, retained in `wordnet/LICENSE.txt`.

Language Bee packages compact English definitions generated from the WordNet database for immediate local lookup. The `wordnet-db` package used to generate the files is MIT licensed; its database files retain Princeton's separate license. The upstream database retains its original WordNet 3.0 copyright/license notice, including in the 3.1 distribution; it is preserved verbatim. The generated files are grouped by first letter under `public/wordnet/` and copied into the extension build.

## Vocabulary frequency data

Language Bee reuses the ranked vocabulary resource from the user's prior LexiLoop project.

That resource is derived from wordfreq 3.1.1 by Robyn Speer. Its source mix includes resources credited by wordfreq such as SUBTLEX and OPUS OpenSubtitles. The derived vocabulary resource is licensed CC BY-SA 4.0.

The retained notice is in `third-party/licenses/VOCABULARY_DATA_LICENSE.md`.

## Original learning notes

`src/dictionary/function-words.ts` contains original Language Bee English explanations and examples for common grammatical words and contractions. They are a limited offline supplement, not a claim to be a complete learner dictionary.

## Kokoro-82M v1.0 local voice

Kokoro is released by hexgrad under Apache-2.0. The unmodified 8-bit ONNX export, tokenizer and selectable English voices are from [onnx-community/Kokoro-82M-v1.0-ONNX, revision 1939ad2](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231). The application uses the ONNX model's token and style input format directly and packages the tokenizer in `public/kokoro/`. It downloads the model and individual voice files on demand from Hugging Face, with ModelScope revision `342bdb72ac003fa6ea7de2526a2bcece78cd6575` and hf-mirror as fallbacks in that order. All sources use the same pinned file sizes and SHA-256 digests. The license and attribution are included in `third-party/licenses/kokoro/LICENSE-Kokoro.txt` and `third-party/licenses/kokoro/NOTICE.md`.

Microsoft ONNX Runtime Web 1.22.0 (MIT) provides the CPU WebAssembly runtime. Its [versioned source](https://github.com/microsoft/onnxruntime/tree/v1.22.0) corresponds to the npm dependency. The MIT license and upstream dependency notices are included in `third-party/licenses/kokoro/`.

English G2P uses the four unmodified [Hexgrad Misaki word lists](https://github.com/hexgrad/misaki/tree/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data) (Apache-2.0). The local ONNX fallback is [nekwo’s export](https://huggingface.co/nekwo/misaki-en-us-g2p-onnx/tree/4b3a605d2f605318ab4f762ab9855c44106528b7) (Apache-2.0) of [Peter Reid’s English G2P model](https://huggingface.co/PeterReid/graphemes_to_phonemes_en_us/tree/a5631b285d18d59483c32c0c3379cb9fac924f4b) (Apache-2.0). Language Bee renames the unmodified ONNX file and extracts only the decoder metadata from the upstream JSON. The license text is in `third-party/licenses/kokoro/Misaki-Apache-2.0.txt`.
