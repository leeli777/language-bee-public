(function() {
  if (window.__LANGUAGE_BEE_BRIDGE_VERSION__ === 3) return;
  window.__LANGUAGE_BEE_BRIDGE_VERSION__ = 3;
  const hostname = window.location.hostname;
  const isYouTube = hostname === 'youtube.com' || hostname.endsWith('.youtube.com');
  const isNetflix = hostname === 'netflix.com' || hostname.endsWith('.netflix.com');
  const isPrime = false;
  const isDisney = false;
  const MAX_TEXT_BYTES = 4 * 1024 * 1024;
  const pageIdentity = () => {
    try { const url = new URL(window.location.href); return isYouTube ? url.searchParams.get('v') : url.pathname; } catch { return null; }
  };
  let identity = pageIdentity(), generation = 0;
  const movieId = () => window.location.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?watch\/(\d+)(?:\/|$)/i)?.[1];
  if (isNetflix) window.addEventListener('language-bee-netflix-reset-session', () => { generation++; });
  const session = () => {
    const next = pageIdentity();
    if (next !== identity) { identity = next; generation++; }
    return { identity, generation, movieId: isNetflix ? movieId() : undefined };
  };
  const current = captured => { const now = session(); return captured.identity === now.identity && captured.generation === now.generation; };
  window.addEventListener('yt-navigate-start', () => { generation++; });
  window.addEventListener('yt-navigate-finish', session);
  window.addEventListener('popstate', session);
  const parsedUrl = raw => { try { return new URL(raw, window.location.href); } catch { return null; } };
  const youtubeCaption = url => isYouTube && url && url.pathname === '/api/timedtext' && (url.hostname === 'youtube.com' || url.hostname.endsWith('.youtube.com'));
  const youtubeTranscriptPanel = url => isYouTube && url?.origin === window.location.origin && url.pathname === '/youtubei/v1/get_panel';
  const sendTranscriptPanel = (text, captured) => {
    if (!captured.identity || !current(captured) || !text || text.length > MAX_TEXT_BYTES ||
        !text.includes('"PAmodern_transcript_view"')) return;
    window.dispatchEvent(new CustomEvent('language-bee-youtube-transcript-panel', { detail: { videoId: captured.identity, text } }));
  };
  const sendCaption = (url, text, captured) => {
    const id = url.searchParams.get('v'), lang = url.searchParams.get('tlang') || url.searchParams.get('lang');
    if (!id || id !== pageIdentity() || !current(captured) || !lang || !text || text.length > MAX_TEXT_BYTES) return;
    window.dispatchEvent(new CustomEvent('language-bee-youtube-caption', { detail: { platform: 'youtube', lang, data: text, url: url.href } }));
  };
  async function boundedText(response) {
    const size = Number(response.headers?.get('content-length') || 0);
    if (size > MAX_TEXT_BYTES) return null;
    const reader = response.body?.getReader();
    if (!reader) { const text = await response.text(); return text.length <= MAX_TEXT_BYTES ? text : null; }
    const decoder = new TextDecoder(); let text = '', total = 0, timedOut = false;
    const timer = setTimeout(() => { timedOut = true; void reader.cancel().catch(() => {}); }, 10000);
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.byteLength;
        if (total > MAX_TEXT_BYTES) { void reader.cancel().catch(() => {}); return null; }
        text += decoder.decode(part.value, { stream: true });
      }
      return timedOut ? null : text + decoder.decode();
    } finally { clearTimeout(timer); reader.releaseLock(); }
  }
  const metadata = (data, captured) => {
    if (!current(captured)) return;
    if (isYouTube && data?.videoDetails?.videoId === pageIdentity()) window.dispatchEvent(new CustomEvent('language-bee-youtube-tracks', { detail: { videoId: data.videoDetails.videoId, data } }));
    if (isNetflix && captured.movieId) {
      const responseId = netflixMovieId(data);
      if (!responseId || responseId === captured.movieId) {
        window.dispatchEvent(new CustomEvent('language-bee-netflix-metadata', { detail: { data, movieId: captured.movieId } }));
      }
    }
  };
  const netflixMetadata = url => isNetflix && (url.hostname === 'netflix.com' || url.hostname.endsWith('.netflix.com')) &&
    /\/(metadata|manifest|playapi)(?:[/.]|$)/i.test(url.pathname);
  const netflixSubtitle = (url, type) => isNetflix && url.protocol === 'https:' &&
    /(^|\.)nflxvideo\.net$/.test(url.hostname) &&
    (/\.(vtt|xml|ttml)$/i.test(url.pathname) || /^(text\/(vtt|xml)|application\/(ttml\+xml|xml))(?:;|$)/i.test(type));
  const sendNetflixSubtitle = (url, data, captured) => {
    if (captured.movieId && current(captured)) {
      window.dispatchEvent(new CustomEvent('language-bee-netflix-subtitle', { detail: { url: url.href, data, movieId: captured.movieId } }));
    }
  };
  const originalXHROpen = XMLHttpRequest.prototype.open;
  const originalXHRSend = XMLHttpRequest.prototype.send;
  const requests = new WeakMap();
  XMLHttpRequest.prototype.open = function(method, url) {
    requests.set(this, { url: parsedUrl(String(url)), session: session() });
    return originalXHROpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function() {
    const xhr = this, request = requests.get(xhr);
    if (request?.url) xhr.addEventListener('load', function() {
      if (!current(request.session)) return;
      try {
        if (xhr.responseType && xhr.responseType !== 'text') return;
        const text = xhr.responseText;
        if (typeof text !== 'string' || text.length > MAX_TEXT_BYTES) return;
        if (youtubeCaption(request.url)) sendCaption(request.url, text, request.session);
        else if (youtubeTranscriptPanel(request.url)) sendTranscriptPanel(text, request.session);
        else if ((isYouTube && request.url.pathname === '/youtubei/v1/player') || netflixMetadata(request.url)) metadata(JSON.parse(text), request.session);
        else if (netflixSubtitle(request.url, xhr.getResponseHeader?.('content-type') || '')) sendNetflixSubtitle(request.url, text, request.session);
      } catch { /* Binary XHRs and malformed page data must never break playback. */ }
    });
    return originalXHRSend.apply(this, arguments);
  };
  const originalFetch = window.fetch;
  window.fetch = async function() {
    const raw = typeof arguments[0] === 'string' ? arguments[0] : arguments[0]?.url || String(arguments[0]);
    const url = parsedUrl(raw), captured = session();
    const response = await originalFetch.apply(this, arguments);
    if (!url || !current(captured)) return response;
    const isTranscriptPanel = youtubeTranscriptPanel(url);
    const isMetadata = (isYouTube && url.pathname === '/youtubei/v1/player') || netflixMetadata(url);
    const type = response.headers?.get('content-type') || '';
    const isNetflixSubtitle = netflixSubtitle(url, type);
    // The native consumer receives its stream immediately. Never clone media segments.
    if ((youtubeCaption(url) || isTranscriptPanel || isMetadata || isNetflixSubtitle) && Number(response.headers?.get('content-length') || 0) <= MAX_TEXT_BYTES) {
      try { void boundedText(response.clone()).then(text => {
        if (!text || !current(captured)) return;
        if (youtubeCaption(url)) sendCaption(url, text, captured);
        else if (isTranscriptPanel) sendTranscriptPanel(text, captured);
        else if (isMetadata) { try { metadata(JSON.parse(text), captured); } catch {} }
        else if (isNetflixSubtitle) sendNetflixSubtitle(url, text, captured);
      }).catch(() => {}); } catch {}
    }
    return response;
  };

  const platform = isYouTube ? 'YouTube' : isNetflix ? 'Netflix' : isPrime ? 'Prime Video' : isDisney ? 'Disney+' : 'unknown';
  console.log('DualSubs [MainWorld]: Interceptors installed for', platform);

  // Helper function to parse subtitle content (TTML or WebVTT)
  function parseSubtitleContent(content) {
    const cues = [];

    // Try TTML format
    if (content.includes('<tt') || content.includes('<?xml')) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(content, 'text/xml');
      const pElements = doc.querySelectorAll('p');

      pElements.forEach((p, index) => {
        const begin = p.getAttribute('begin');
        const end = p.getAttribute('end');
        let text = '';

        p.childNodes.forEach(node => {
          if (node.nodeType === Node.TEXT_NODE) {
            text += node.textContent;
          } else if (node.nodeName === 'br') {
            text += '\n';
          } else if (node.nodeType === Node.ELEMENT_NODE) {
            text += node.textContent;
          }
        });

        text = text.trim();
        if (begin && end && text) {
          cues.push({
            id: 'netflix-' + index,
            startTime: parseTTMLTimestamp(begin),
            endTime: parseTTMLTimestamp(end),
            text: text
          });
        }
      });
    }
    // Try WebVTT format
    else if (content.includes('WEBVTT') || content.includes('-->')) {
      const lines = content.split('\n');
      let i = 0;

      while (i < lines.length && !lines[i].includes('-->')) {
        i++;
      }

      while (i < lines.length) {
        const line = lines[i].trim();

        if (line.includes('-->')) {
          const parts = line.split('-->');
          const startTime = parseVTTTimestamp(parts[0].trim());
          const endTime = parseVTTTimestamp(parts[1].split(' ')[0].trim());

          i++;
          const textLines = [];
          while (i < lines.length && lines[i].trim() !== '') {
            textLines.push(lines[i].trim());
            i++;
          }

          if (textLines.length > 0) {
            cues.push({
              id: 'netflix-' + cues.length,
              startTime: startTime,
              endTime: endTime,
              text: textLines.join('\n').replace(/<[^<>]*>/g, '')
            });
          }
        }
        i++;
      }
    }

    return cues;
  }

  function parseTTMLTimestamp(timestamp) {
    if (timestamp.endsWith('t')) {
      return parseInt(timestamp.slice(0, -1), 10) / 10000000;
    }
    const tickMatch = timestamp.match(/(\d+)t/);
    if (tickMatch) {
      return parseInt(tickMatch[1], 10) / 10000000;
    }
    return parseVTTTimestamp(timestamp);
  }

  function parseVTTTimestamp(timestamp) {
    const parts = timestamp.split(':');
    let seconds = 0;

    if (parts.length === 3) {
      seconds += parseInt(parts[0], 10) * 3600;
      seconds += parseInt(parts[1], 10) * 60;
      seconds += parseFloat(parts[2].replace(',', '.'));
    } else if (parts.length === 2) {
      seconds += parseInt(parts[0], 10) * 60;
      seconds += parseFloat(parts[1].replace(',', '.'));
    }

    return seconds;
  }

  // Netflix: Try to access player API for subtitle tracks
  if (isNetflix) {
    let primaryCaptureMovie = null;
    let primaryCaptureLanguage = null; // Only ONE language can be captured (what Netflix displays)
    let capturedCues = new Map(); // Map<lang, SubtitleCue[]>
    let lastCapturedText = '';
    let cueId = 0;
    let fullEpoch = 0;
    const fullTracks = new Map();

    window.addEventListener('language-bee-netflix-reset-session', function() {
      fullEpoch++;
      primaryCaptureMovie = null;
      fullTracks.clear();
      capturedCues.clear();
      primaryCaptureLanguage = null;
      lastCapturedText = '';
      cueId = 0;
    });

    const getNetflixPlayer = () => {
      try {
        const netflix = window.netflix;
        if (!netflix) return null;
        const api = netflix.appContext.state.playerApp.getAPI();
        const videoPlayer = api.videoPlayer;
        const sessions = videoPlayer.getAllPlayerSessionIds();
        const expectedId = movieId();
        // The route changes before Netflix retires the previous player.
        // Never discover tracks or seek through a player for another episode.
        if (!expectedId) return null;
        for (const id of [...sessions].reverse()) {
          const player = videoPlayer.getVideoPlayerBySessionId(id);
          if (String(player?.getMovieId?.()) === expectedId) return player;
        }
        return null;
      } catch (e) {
        return null;
      }
    };

    window.addEventListener('language-bee-netflix-seek', function(event) {
      const time = event.detail && event.detail.time;
      if (!Number.isFinite(time) || time < 0) return;
      try {
        const player = getNetflixPlayer();
        // Resolve the current session for every request; never fall back to a
        // raw media seek on this platform. The practice controller times out.
        if (player && typeof player.seek === 'function') {
          // Netflix requires integer milliseconds; fractional requests can be ignored.
          player.seek(Math.round(time * 1000));
        }
      } catch {
        console.warn('LanguageBee: Netflix seek unavailable');
      }
    });

    const playerTracks = player => {
      const active = player.getTimedTextTrack?.();
      return (player.getTimedTextTrackList?.() || []).flatMap(raw => {
        const track = classifyNetflixTrack(raw);
        if (!track) return [];
        if (active) track.active = raw === active || !!track.trackId && track.trackId === String(active.trackId || active.id);
        return [{ ...track, raw }];
      });
    };

    let trackSnapshot = '';
    const checkNetflixPlayer = (force = false) => {
      try {
        const player = getNetflixPlayer();
        if (!player) return false;
        const tracks = playerTracks(player).map(({ raw, ...track }) => track);
        const snapshot = JSON.stringify([movieId(), fullEpoch, tracks]);
        if (force || snapshot !== trackSnapshot) {
          trackSnapshot = snapshot;
          window.dispatchEvent(new CustomEvent('language-bee-netflix-player-tracks', { detail: { tracks, movieId: movieId() } }));
        }
        return tracks.length > 0;
      } catch { return false; }
    };

    // A session/video reset may clear the adapter after our initial broadcast.
    // Always resolve explicit requests against the current player.
    window.addEventListener('language-bee-netflix-request-tracks', () => checkNetflixPlayer(true));
    checkNetflixPlayer();
    setInterval(() => {
      if (movieId() && !document.hidden && document.querySelector('video')) checkNetflixPlayer();
    }, 1000);

    // Monitor Netflix's subtitle overlay using MutationObserver
    const setupSubtitleObserver = () => {
      const findSubtitleContainer = () => {
        return document.querySelector('.player-timedtext') ||
               document.querySelector('[data-uia="player"] .player-timedtext-text-container') ||
               document.querySelector('.watch-video--player-view .player-timedtext');
      };

      const extractSubtitleText = (container) => {
        if (!container) return '';

        // A cue may have several sibling text containers, one per visible line.
        // Read them all so the captured cue matches Netflix's complete caption.
        const textContainer = container;

        // Get all text content but deduplicate by getting only leaf text nodes
        const getLeafText = (element) => {
          const texts = [];
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, null, false);
          let node;
          while (node = walker.nextNode()) {
            const text = node.textContent?.trim();
            if (text) texts.push(text);
          }
          return texts;
        };

        const texts = getLeafText(textContainer);
        // Join with space, remove duplicate consecutive phrases
        const result = texts.join(' ').replace(/\s+/g, ' ').trim();
        return result;
      };

      const captureCurrentCue = () => {
        const video = document.querySelector('video');
        // A seek destination is not an observed caption boundary. Wait until
        // the media seek settles before changing the captured-text state.
        if (!video || primaryCaptureMovie !== movieId()) return;
        if (video.seeking) { lastCapturedText = ''; return; }
        const container = findSubtitleContainer();
        const text = extractSubtitleText(container);

        if (!text && lastCapturedText && primaryCaptureLanguage) {
          window.dispatchEvent(new CustomEvent('language-bee-netflix-live-clear', {
            detail: { movieId: primaryCaptureMovie, language: primaryCaptureLanguage, time: video ? video.currentTime : 0 }
          }));
          lastCapturedText = '';
          return;
        }

        if (text && text !== lastCapturedText && primaryCaptureLanguage) {
          const currentTime = video.currentTime;

          // Create cue with estimated timing
          const cue = {
            id: 'netflix-live-' + (cueId++),
            startTime: currentTime,
            endTime: currentTime + 4, // Placeholder until native clear/replacement
            endTimeEstimated: true,
            text: text
          };

          // Only send to the PRIMARY capture language (the one Netflix is displaying)
          // The other language will get translated by SubtitleController
          if (!capturedCues.has(primaryCaptureLanguage)) {
            capturedCues.set(primaryCaptureLanguage, []);
          }
          capturedCues.get(primaryCaptureLanguage).push(cue);

          // Dispatch live cue event for primary language only
          window.dispatchEvent(new CustomEvent('language-bee-netflix-live-cue', {
            detail: { movieId: primaryCaptureMovie, language: primaryCaptureLanguage, cue: cue }
          }));

          lastCapturedText = text;
        }
      };

      // Create observer for subtitle changes
      const observer = new MutationObserver(() => {
        captureCurrentCue();
      });

      let observedContainer;
      let observedVideo;
      const resetText = () => { lastCapturedText = ''; };
      setInterval(() => {
        const container = findSubtitleContainer();
        if (container !== observedContainer) {
          observer.disconnect();
          observedContainer = container;
          if (container) observer.observe(container, { childList: true, subtree: true, characterData: true });
        }
        const video = document.querySelector('video');
        if (video !== observedVideo) {
          observedVideo?.removeEventListener('seeking', resetText);
          observedVideo = video;
          video?.addEventListener('seeking', resetText);
          resetText();
        }
        captureCurrentCue();
      }, 250);
    };

    // Start subtitle observer after a short delay
    setTimeout(setupSubtitleObserver, 2000);

    // Resolve only already-loaded subtitle resources belonging to the selected track.
    // Bounded, cycle-safe traversal; getters are not invoked and media keys are never read.
    function resolvedTrackUrl(trackId) {
      const root = window.netflix?.player?.MediaSession;
      if (!root || !trackId) return null;
      const queue = [[root, 0]];
      const visited = new WeakSet();
      for (let cursor = 0; cursor < queue.length && cursor < 20000; cursor++) {
        const [node, depth] = queue[cursor];
        if (!node || !['object', 'function'].includes(typeof node) || visited.has(node)) continue;
        visited.add(node);
        let fields;
        try { fields = Object.getOwnPropertyDescriptors(node); } catch { continue; }
        if (fields.trackId?.value === trackId && Array.isArray(fields.urls?.value)) {
          for (const item of fields.urls.value) {
            const url = item?.url;
            try { const parsed = new URL(url); if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.nflxvideo.net')) return url; } catch {}
          }
        }
        if (depth < 16) for (const [key, field] of Object.entries(fields)) {
          if (['prototype', '__proto__', 'constructor'].includes(key)) continue;
          const value = field.value;
          if (value && (typeof value === 'object' || typeof value === 'function') && queue.length < 25000) queue.push([value, depth + 1]);
        }
      }
      return null;
    }

    // Listen for subtitle requests from content script
    window.addEventListener('language-bee-netflix-request-subtitles', async function(event) {
      const { language: requestedLang, requestId, movieId: requestedMovie } = event.detail;
      const epoch = fullEpoch;
      const captured = session();
      const stillCurrent = () => epoch === fullEpoch && current(captured) && requestedMovie === movieId();
      const reply = detail => {
        if (stillCurrent()) window.dispatchEvent(new CustomEvent('language-bee-netflix-subtitle-cues', {
          detail: { language: requestedLang, ...detail, requestId, movieId: requestedMovie }
        }));
      };
      if (!requestedMovie || !requestId || !stillCurrent()) return;
      try {
        const player = getNetflixPlayer();
        if (!player || !document.querySelector('video')) { reply({ mode: 'live', cues: [] }); return; }
        const selected = selectNetflixTrack(playerTracks(player), requestedLang);
        if (selected) {
          const track = selected.raw;
          const cacheKey = JSON.stringify([requestedMovie, selected.language, selected.trackId, selected.type]);
          const full = data => reply({ data, mode: 'full', trackId: selected.trackId, authoritative: true });
          if (fullTracks.has(cacheKey)) { full(fullTracks.get(cacheKey)); return; }

          // Try to find URL in track object (various possible locations)
          const findUrl = (obj, depth = 0) => {
            if (!obj || depth > 3) return null;
            if (typeof obj === 'string') {
              try { const url = new URL(obj); if (url.protocol === 'https:' && /(^|\.)nflxvideo\.net$/.test(url.hostname)) return url.href; } catch {}
            }
            if (typeof obj === 'object') {
              for (const key of Object.keys(obj)) {
                const result = findUrl(obj[key], depth + 1);
                if (result) return result;
              }
            }
            return null;
          };

          let subtitleUrl = findUrl(track) || resolvedTrackUrl(track.trackId);
          // Only activate the primary track; secondary fallback must not change native captions.
          if (!subtitleUrl && primaryCaptureLanguage === null) {
            primaryCaptureLanguage = requestedLang;
            primaryCaptureMovie = requestedMovie;
            try { player.setTimedTextTrack(track); } catch {}
          }
          if (!subtitleUrl && window.netflix?.player?.MediaSession) {
            for (let attempt = 0; attempt < 12 && stillCurrent(); attempt++) {
              await new Promise(resolve => setTimeout(resolve, 250));
              subtitleUrl = resolvedTrackUrl(track.trackId);
              if (subtitleUrl) break;
            }
          }
          if (!stillCurrent() || getNetflixPlayer() !== player) return;
          if (subtitleUrl) {
            try {
              const response = await originalFetch.call(window, subtitleUrl, { signal: AbortSignal.timeout(6000), redirect: 'error' });
              if (!response.ok) throw new Error('Subtitle unavailable');
              const content = await response.text();
              if (!stillCurrent() || getNetflixPlayer() !== player) return;
              if (content.length > 10000000 || !/(<tt[\s>]|<\w+:tt[\s>]|WEBVTT|-->)/.test(content)) throw new Error('Unsupported subtitle');
              fullTracks.set(cacheKey, content);
              full(content);
              return;
            } catch { /* Live capture remains available, with explicit partial status. */ }
          }
          if (stillCurrent()) {
            const isPrimary = enableLiveMode(requestedLang, track, player);
            reply({ cues: isPrimary ? capturedCues.get(requestedLang) ?? [] : [],
              mode: isPrimary ? 'live' : 'needs-translation' });
          }
        } else reply({ mode: 'none', cues: [] });
      } catch { reply({ mode: 'error', cues: [] }); }
    });

    function enableLiveMode(lang, track, player) {
      if (primaryCaptureLanguage === null) {
        primaryCaptureLanguage = lang;
        primaryCaptureMovie = movieId();
        lastCapturedText = '';
        try { player.setTimedTextTrack(track); } catch {}
      }
      return primaryCaptureLanguage === lang;
    }

    window.addEventListener('language-bee-netflix-set-capture-lang', function(event) {
      const { language, incomplete, movieId: requestedMovie } = event.detail;
      if (!incomplete || requestedMovie !== movieId()) return;
      const player = getNetflixPlayer();
      const track = player && selectNetflixTrack(playerTracks(player), language);
      if (!track) return;
      fullTracks.delete(JSON.stringify([requestedMovie, track.language, track.trackId, track.type]));
      enableLiveMode(language, track.raw, player);
    });
  }
})();
