# Install Language Bee Beta · 安装 Language Bee 测试版

See **docs/BETA_START.html** in the source archive. The extension interface is in Simplified Chinese.\
可在源码包内打开 **docs/BETA_START.html**。扩展界面为简体中文。

1. **Install.** Keep the extracted folder in a permanent location. Open `chrome://extensions` in desktop Chrome, turn on **Developer mode**, click **Load unpacked**, and select the extracted folder that contains `manifest.json`. Find the Language Bee bee icon in the toolbar’s Extensions menu and pin it if desired.\
   **安装。** 把解压后的文件夹放在固定位置。在桌面版 Chrome 打开 `chrome://extensions`，启用**开发者模式**，选择**加载已解压的扩展程序**，选中含 `manifest.json` 的解压目录。在工具栏的拼图菜单中找到 Language Bee 蜜蜂图标，可将其固定。
2. **Save and review a phrase.** Play a YouTube video with English captions. Reload the video tab once if it was already open before installation. Enable **CC** and select English in the player settings. Move the pointer over the player and click the **bee icon** in the lower-left controls to open the transcript. Click a subtitle row, then **⋯ → 手动选择短语**, choose the first and last words in one sentence, and click **收藏短语**. In the toolbar popup, choose **打开词库与复习 → 开始复习**. A phrase with an original sentence can be reviewed before you add a definition.\
   **收藏并复习短语。** 播放带英文字幕的 YouTube 视频。若视频在安装前已打开，先重新载入该标签页。开启 **CC**，在播放器设置中选英文。将鼠标移到播放器，在左下方控制栏点**小蜜蜂图标** 打开逐字稿。点击一条字幕，再选 **⋯ → 手动选择短语**，在同一句中选首词和末词，点 **收藏短语**。在工具栏弹窗中选 **打开词库与复习 → 开始复习**。带原句的短语可以先复习，再补释义。
3. **Keep a backup.** In the library, open **数据管理** and export the full JSON backup.\
   **保留备份。** 在词库中打开**数据管理**，导出完整 JSON 备份。

Click a speaker button and confirm the one-time Kokoro voice model download (about 88 MiB). Your selection plays automatically when ready. The online dictionary is optional in Settings. Netflix is experimental and off by default.\
首次点击朗读时，确认一次性从 Hugging Face 下载约 88 MiB 的 Kokoro 语音模型。下载完成后自动朗读刚才选中的词或句子。之后可离线朗读，设置中切换的音色按需下载。在线词典可在设置中开启。Netflix 为实验性功能，默认关闭。

## Privacy

Vocabulary and the subtitle context you choose to save stay in your browser. Saved context can include subtitle lines, video title, URL and playback position.

- **Subtitles.** Netflix and YouTube receive requests for native caption resources for the current video, with the platform's caption request parameters.
- **Dictionary.** WordNet runs locally. If you enable online lookup, DictionaryAPI.dev receives the selected English word, and Datamuse can receive it if the first service fails or has no definition. External dictionary links send the word in the destination URL when opened.
- **Translation.** Optional whole-episode translation uses Chrome Translator on the device. Chrome may download its translation model on first use. Subtitle text stays on the device and progress lasts for the viewing session.
- **Voice.** The Kokoro English model and selected voice download from Hugging Face after first-use consent. Cached voices run on device without external requests.

**隐私。** 除了你主动收藏的词汇及字幕上下文，Language Bee 不保留浏览或观看历史。收藏的上下文可能包含原句、相邻字幕、视频标题、链接和播放位置。字幕处理只使用临时内存。仅在启用在线词典并查词时，DictionaryAPI.dev 会收到所选词条，失败或没有释义时才查询 Datamuse。主动打开外部词典链接时，目标网站会收到词条。发音资源按需从 Hugging Face 下载，朗读文本和音频在设备上处理。整集字幕使用浏览器本地翻译，翻译进度仅在当前页面保留。
