[公开隐私政策 / Public Privacy Policy](https://docs.google.com/document/d/10CrTvxDugtcpC3HkhncLMK6bTRO5qcBB5eZ-WhPXolM/edit?usp=drivesdk)

# Language Bee 隐私政策 / Language Bee Privacy Policy

## 中文

最后更新：2026-12-06

Language Bee 是用于在 YouTube 和 Netflix 上学习英语的浏览器扩展。扩展没有账号系统、遥测或 Language Bee 服务器。我们不出售、不出租、也不将用户数据用于广告或跨站追踪。

**本机保存的数据。** 设置、词库和复习进度保存在浏览器本机。你主动收藏的内容可能包含原句、相邻字幕、视频标题、链接和播放位置。你可以在词库中管理或删除收藏，也可以手动导出完整的 JSON 备份，其中包括回收区。你可以决定备份的保存位置以及是否分享。

1. **平台字幕。** 在 YouTube 观看页，扩展可通过 YouTube 的 `/api/timedtext` 读取当前视频的原生字幕，也可使用页面已收到的原生逐字稿。在 Netflix 观看页，扩展可从 Netflix 的字幕 CDN（`*.nflxvideo.net`）读取本集原生字幕。平台会收到常规字幕资源请求参数。未收藏的字幕仅在当前观看页临时处理。
2. **可选在线词典。** 内置 WordNet 在本机查询。在线词典默认关闭。启用后，所选词条可发送给 `api.dictionaryapi.dev`。该服务失败或没有释义时，可查询 `api.datamuse.com`。当你主动打开 Cambridge、Oxford、Longman、Merriam-Webster 或自定义词典链接时，目标网址会包含所选词条。
3. **本机翻译。** 缺少中文字幕轨时，你可以在支持的浏览器上启用 Chrome Translator，并在逐字稿中请求整集补译。浏览器可能下载翻译模型。字幕文本在设备上处理，补译进度会在观看页关闭或刷新时清空。
4. **朗读资源下载。** 首次确认后，扩展会从 `huggingface.co` 下载固定版本的 Kokoro 模型和所选音色，并缓存在浏览器本机。下载可能重定向至 Hugging Face 的分发域名（`*.hf.co`、`cdn-lfs.huggingface.co` 或 `*.cdn-lfs.huggingface.co`）。新音色按需下载，资源已缓存时可以离线朗读，也可以在设置中清除语音缓存。朗读文本和生成的音频均留在设备上。

平台、在线词典和模型托管服务按各自的隐私政策处理它们收到的请求。

如有隐私问题，请联系开发者 flint@paperbee.asia。

## English

Last updated: 2026-12-06

Language Bee is a browser extension for learning English on YouTube and Netflix. The extension has no account system, telemetry, or Language Bee server. We do not sell or rent user data, and we do not use it for advertising or cross-site tracking.

**Local storage.** Settings, vocabulary, and review progress are stored locally in your browser. Items you choose to save may include the original sentence, neighboring captions, the video title and URL, and the playback position. You can manage or delete saved items in the vocabulary library and manually export a complete JSON backup that includes items in the trash. You control where the backup is stored and whether you share it.

1. **Platform captions.** On YouTube watch pages, the extension can retrieve native captions for the current video through YouTube’s `/api/timedtext` endpoint and use native transcripts the page has already received. On Netflix watch pages, it can fetch native captions for the current episode from Netflix’s caption CDN (`*.nflxvideo.net`). The platforms receive the usual caption resource request parameters. Unsaved captions are processed only temporarily on the current watch page.
2. **Optional online dictionaries.** Built-in WordNet lookups run locally. Online lookup is off by default. If you enable it, the selected word can be sent to `api.dictionaryapi.dev`. If that service fails or has no definition, the extension may query `api.datamuse.com`. When you choose to open Cambridge, Oxford, Longman, Merriam-Webster, or a custom dictionary link, the destination URL contains the selected word.
3. **On-device translation.** When no Chinese caption track is available, you can enable Chrome Translator in a supported browser and request whole-episode translation in the transcript panel. The browser may download a translation model. Caption text is processed on your device, and translation progress is cleared when the watch page is closed or reloaded.
4. **Pronunciation downloads.** After first-use confirmation, the extension downloads pinned Kokoro model and selected voice assets from `huggingface.co` and caches them locally in your browser. Downloads may redirect to Hugging Face distribution domains (`*.hf.co`, `cdn-lfs.huggingface.co`, or `*.cdn-lfs.huggingface.co`). Additional voices download on demand. Pronunciation works offline when the required assets are cached. You can clear the speech cache in Settings. Pronunciation text and generated audio stay on your device.

Each platform, online dictionary, and model hosting service handles the requests it receives under its own privacy policy.

For privacy questions, contact the developer at flint@paperbee.asia.
