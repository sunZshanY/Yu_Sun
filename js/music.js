/**
 * Omiaちゃん Blog — 音乐播放器 v2.0
 * =====================================
 * 原创实现：右侧悬浮播放器，无第三方依赖。
 * 播放列表：data/music.json（数组 playlist，字段 title/artist/url/cover）。
 *
 * 稳定性处理：
 * - 播放列表请求带超时与重试；失败时回退到上次缓存或内置列表。
 * - 音频网络错误 / 缓冲超时会按曲目、备用地址自动重试。
 * - 断网时保留进度，网络恢复后自动继续。
 * - 全部曲目不可用时不会无限循环，会提示用户手动重试。
 * - 封面加载失败时自动回退到渐变占位，不影响播放。
 * - url 支持字符串、字符串数组，另可用 fallback 提供备用地址。
 */
(function () {
    'use strict';

    function T(key, fallback) {
        return window.OmiI18n ? window.OmiI18n.t(key, fallback) : fallback;
    }

    var LIST_URL = 'data/music.json';
    var LIST_CACHE_KEY = 'omia.music.playlist.v1';
    var FETCH_TIMEOUT = 8000;
    var FETCH_ATTEMPTS = 2;
    var MAX_NETWORK_RETRIES = 3;
    var RETRY_DELAYS = [1200, 2800, 5000];
    var STALL_TIMEOUT = 15000;
    var WATCHDOG_TICK = 4000;
    var AUTO_NEXT_DELAY = 2200;
    var ERROR_GUARD_MS = 600;

    // 首次访问且 data/music.json 请求失败时的兜底列表（本地文件）
    var DEFAULT_PLAYLIST = [
        {
            title: 'Never Gonna Give You Up',
            artist: 'Rick Astley',
            url: 'music/never-gonna-give-you-up.mp3',
            cover: 'images/music/never-gonna-give-you-up.jpg'
        },
        {
            title: 'Hong Kong (feat. 王菲季候风)',
            artist: 'The Weeknd',
            url: 'music/hong-kong-the-weeknd.mp3',
            cover: ''
        }
    ];

    var playlist = [];
    var listState = 'loading'; // loading | ready
    var index = -1;
    var audio = null;
    var currentTrack = null;
    var sources = [];
    var sourceIndex = 0;
    var wantPlay = false;
    var currentFailed = false;
    var retryCount = 0;
    var consecutiveFailures = 0;
    var resumeAt = 0;
    var pendingSeek = 0;
    var retryTimer = null;
    var autoNextTimer = null;
    var watchdog = null;
    var coverToken = 0;
    var lastActivity = 0;
    var lastErrorAt = 0;
    var lastErrorSrc = '';
    var lastErrorCode = -1;
    var loadPending = false;
    var seeking = false;

    function $(s) { return document.querySelector(s); }

    var panel = $('#musicPanel');
    var fab = $('#musicFab');
    var cover = $('#musicCover');
    var coverImg = $('#musicCoverImg');
    var coverNote = cover ? cover.querySelector('svg') : null;
    var titleEl = $('#musicTitle');
    var artistEl = $('#musicArtist');
    var progress = $('#musicProgress');
    var fill = $('#musicProgressFill');
    var curEl = $('#musicCur');
    var durEl = $('#musicDur');
    var playBtn = $('#musicPlay');
    var playIcon = $('#musicPlayIcon');
    var prevBtn = $('#musicPrev');
    var nextBtn = $('#musicNext');
    var listEl = $('#musicList');

    var ICON_PLAY = '<path d="M8 5v14l11-7z"></path>';
    var ICON_PAUSE = '<path d="M6 5h4v14H6zM14 5h4v14h-4z"></path>';

    function fmt(sec) {
        if (!isFinite(sec) || sec < 0) sec = 0;
        sec = Math.floor(sec);
        var m = Math.floor(sec / 60);
        var s = sec % 60;
        return m + ':' + (s < 10 ? '0' : '') + s;
    }

    function setPlaying(on) {
        if (!fab || !playIcon || !playBtn) return;
        fab.classList.toggle('playing', !!on);
        playIcon.innerHTML = on ? ICON_PAUSE : ICON_PLAY;
        playBtn.setAttribute('aria-label', on ? T('music.pause', '暂停') : (currentFailed ? T('music.retry', '重试播放') : T('music.play', '播放')));
        playBtn.title = on ? T('music.pause', '暂停') : (currentFailed ? T('music.retry', '重试播放') : T('music.play', '播放'));
    }

    function setStatus(text, isError) {
        if (!artistEl) return;
        artistEl.textContent = text;
        artistEl.classList.toggle('error', !!isError);
    }

    function restoreArtist() {
        if (!artistEl) return;
        artistEl.classList.remove('error');
        var t = playlist[index];
        artistEl.textContent = t ? (t.artist || '') : T('music.startHint', '点击下方曲目开始');
    }

    function setCurrent(i) {
        var items = listEl ? listEl.querySelectorAll('li') : [];
        items.forEach(function (li, n) { li.classList.toggle('current', n === i); });
    }

    function markItemError(i, on) {
        var items = listEl ? listEl.querySelectorAll('li') : [];
        if (i >= 0 && items[i]) items[i].classList.toggle('error', !!on);
    }

    function trackSources(t) {
        var out = [];
        function push(v) {
            if (Array.isArray(v)) {
                v.forEach(push);
                return;
            }
            if (typeof v !== 'string') return;
            v = v.trim();
            if (v && out.indexOf(v) < 0) out.push(v);
        }
        if (!t) return out;
        push(t.url);
        push(t.urls);
        push(t.sources);
        push(t.fallback);
        return out;
    }

    function normalizePlaylist(raw) {
        var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.playlist) ? raw.playlist : []);
        var out = [];
        list.forEach(function (t) {
            if (!t || typeof t !== 'object') return;
            var urls = trackSources(t);
            var title = typeof t.title === 'string' ? t.title.trim() : '';
            var artist = typeof t.artist === 'string' ? t.artist.trim() : '';
            var coverUrl = typeof t.cover === 'string' ? t.cover.trim() : '';
            if (!title && !urls.length) return;
            out.push({ title: title, artist: artist, url: urls, cover: coverUrl });
        });
        return out;
    }

    function hasPlayable(i) {
        return !!(playlist[i] && trackSources(playlist[i]).length);
    }

    function playableCount() {
        var n = 0;
        playlist.forEach(function (t) {
            if (trackSources(t).length) n++;
        });
        return n;
    }

    function firstPlayable() {
        for (var i = 0; i < playlist.length; i++) {
            if (hasPlayable(i)) return i;
        }
        return -1;
    }

    function findPlayable(from, dir) {
        var n = playlist.length;
        if (!n) return -1;
        var start = from < 0 ? (dir > 0 ? -1 : 0) : from;
        for (var step = 1; step <= n; step++) {
            var j = ((start + dir * step) % n + n) % n;
            if (hasPlayable(j)) return j;
        }
        return -1;
    }

    function renderList() {
        if (!listEl) return;
        listEl.innerHTML = '';

        if (listState === 'loading' && !playlist.length) {
            var loading = document.createElement('li');
            loading.className = 'music-empty';
            loading.textContent = T('music.loadingList', '正在加载播放列表…');
            loading.style.cursor = 'default';
            listEl.appendChild(loading);
            return;
        }

        if (!playlist.length) {
            var empty = document.createElement('li');
            empty.className = 'music-empty';
            empty.textContent = T('music.emptyList', '播放列表为空，编辑 data/music.json 添加歌曲');
            empty.style.cursor = 'default';
            listEl.appendChild(empty);
            return;
        }

        playlist.forEach(function (t, i) {
            var playable = hasPlayable(i);
            var li = document.createElement('li');
            li.title = (t.title || (T('music.track', '曲目 ') + (i + 1))) + (t.artist ? ' - ' + t.artist : '') +
                (playable ? '' : T('music.noAudioShort', '（暂无音频）'));
            if (!playable) li.classList.add('unavailable');
            li.innerHTML = '<span class="music-item-title"></span><span class="music-item-artist"></span>';
            li.querySelector('.music-item-title').textContent = t.title || (T('music.track', '曲目 ') + (i + 1));
            li.querySelector('.music-item-artist').textContent = t.artist || (playable ? '' : T('music.noAudio', '暂无音频'));
            li.addEventListener('click', function () { loadTrack(i, true); });
            listEl.appendChild(li);
        });
        setCurrent(index);
        if (currentFailed) markItemError(index, true);
    }

    function setCover(src) {
        var token = ++coverToken;
        if (coverImg) {
            coverImg.hidden = true;
            coverImg.removeAttribute('src');
        }
        if (cover) cover.style.backgroundImage = '';
        if (coverNote) coverNote.style.display = '';

        if (!src) return;

        if (!coverImg) {
            // 兼容旧版结构：没有 img 元素时退回背景图
            if (cover) cover.style.backgroundImage = "url('" + src + "')";
            if (coverNote) coverNote.style.display = 'none';
            return;
        }

        coverImg.onload = function () {
            if (token !== coverToken) return;
            coverImg.hidden = false;
            if (coverNote) coverNote.style.display = 'none';
        };
        coverImg.onerror = function () {
            if (token !== coverToken) return;
            coverImg.hidden = true;
            if (coverNote) coverNote.style.display = '';
        };
        coverImg.referrerPolicy = 'no-referrer';
        coverImg.src = src;
    }

    function updateMeta() {
        var t = playlist[index];
        if (!t) {
            if (titleEl) titleEl.textContent = T('music.notPlaying', '未在播放');
            if (artistEl) {
                artistEl.classList.remove('error');
                artistEl.textContent = T('music.startHint', '点击下方曲目开始');
            }
            setCover('');
            return;
        }
        if (titleEl) titleEl.textContent = t.title || (T('music.track', '曲目 ') + (index + 1));
        restoreArtist();
        setCover(t.cover);
    }

    function updateProgress() {
        if (!audio || !fill || !progress) return;
        var d = audio.duration || 0;
        var c = audio.currentTime || 0;
        var pct = d && isFinite(d) ? (c / d) * 100 : 0;
        fill.style.width = pct + '%';
        if (curEl) curEl.textContent = fmt(c);
        if (durEl) durEl.textContent = d && isFinite(d) ? fmt(d) : '0:00';
        progress.setAttribute('aria-valuenow', String(Math.round(pct)));
        if (!seeking && c > 0) resumeAt = c;
        // 连续播放超过 5 秒才认为这首真正成功，避免“刚播就断”的曲目无限重试 / 互相跳过
        if (wantPlay && c >= 5) {
            retryCount = 0;
            consecutiveFailures = 0;
        }
    }

    function touch() {
        lastActivity = Date.now();
    }

    function getPosition() {
        if (audio && isFinite(audio.currentTime) && audio.currentTime > 0) {
            resumeAt = audio.currentTime;
        }
        return resumeAt;
    }

    function clearRetryTimer() {
        if (retryTimer) {
            clearTimeout(retryTimer);
            retryTimer = null;
        }
    }

    function clearAutoNext() {
        if (autoNextTimer) {
            clearTimeout(autoNextTimer);
            autoNextTimer = null;
        }
    }

    function ensureAudio() {
        if (audio) return;
        audio = new Audio();
        audio.preload = 'auto';
        audio.addEventListener('loadedmetadata', onLoadedMetadata);
        audio.addEventListener('durationchange', updateProgress);
        audio.addEventListener('timeupdate', function () {
            touch();
            updateProgress();
        });
        audio.addEventListener('progress', touch);
        audio.addEventListener('loadstart', touch);
        audio.addEventListener('canplay', touch);
        audio.addEventListener('playing', onPlaying);
        audio.addEventListener('pause', function () {
            if (!wantPlay) setPlaying(false);
        });
        audio.addEventListener('waiting', function () {
            if (wantPlay && !audio.error) setStatus(T('music.buffering', '缓冲中…'));
        });
        audio.addEventListener('stalled', function () {
            if (wantPlay && !audio.error) setStatus(T('music.slowBuffering', '网络较慢，缓冲中…'));
        });
        audio.addEventListener('ended', function () {
            resumeAt = 0;
            pendingSeek = 0;
            next();
        });
        audio.addEventListener('error', handleMediaError);
    }

    function onLoadedMetadata() {
        touch();
        loadPending = false;
        if (pendingSeek > 0) {
            var target = pendingSeek;
            pendingSeek = 0;
            try {
                var max = (isFinite(audio.duration) && audio.duration > 0)
                    ? Math.max(0, audio.duration - 0.25)
                    : target;
                audio.currentTime = Math.min(target, max);
                resumeAt = audio.currentTime;
            } catch (e) { /* 某些浏览器在元数据未就绪时不允许 seek */ }
        }
        updateProgress();
        if (wantPlay) playNow();
    }

    function onPlaying() {
        if (!wantPlay) {
            // 播放事件与用户暂停发生竞争时，以用户操作为准
            try { audio.pause(); } catch (e) { /* ignore */ }
            loadPending = false;
            setPlaying(false);
            return;
        }
        touch();
        loadPending = false;
        clearRetryTimer();
        currentFailed = false;
        markItemError(index, false);
        restoreArtist();
        setPlaying(true);
    }

    function playNow() {
        if (!audio || !wantPlay) return;
        var p;
        try {
            p = audio.play();
        } catch (e) {
            onPlayRejected(e);
            return;
        }
        if (p && typeof p.then === 'function') {
            p.then(null, onPlayRejected);
        }
    }

    function onPlayRejected(err) {
        if (!wantPlay) return;
        if (err && err.name === 'AbortError') return;
        if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
            wantPlay = false;
            loadPending = false;
            setPlaying(false);
            setStatus(T('music.autoplayBlocked', '浏览器阻止了自动播放，请点击播放按钮'), true);
            return;
        }
        // NotSupportedError 会同时触发 error 事件，交给统一错误处理，避免重复切换音源
        if (err && err.name === 'NotSupportedError') return;
        handleMediaError();
    }

    function waitForNetwork() {
        clearRetryTimer();
        clearAutoNext();
        loadPending = false;
        wantPlay = true;
        if (audio) {
            try { audio.pause(); } catch (e) { /* ignore */ }
        }
        setPlaying(true);
        setStatus(T('music.networkOffline', '网络已断开，恢复后将自动继续…'), true);
    }

    function tryNextSource() {
        if (sourceIndex >= sources.length - 1) return false;
        sourceIndex++;
        retryCount = 0;
        setStatus(T('music.tryingBackup', '正在尝试备用音频地址…'));
        setPlaying(true);
        startSource();
        return true;
    }

    function scheduleRetry(delay) {
        clearRetryTimer();
        retryTimer = setTimeout(function () {
            retryTimer = null;
            if (!wantPlay) return;
            if (navigator.onLine === false) {
                waitForNetwork();
                return;
            }
            setStatus(T('music.reconnecting', '正在重新连接…'));
            setPlaying(true);
            startSource();
        }, delay);
    }

    function failCurrent(reason) {
        clearRetryTimer();
        clearAutoNext();
        loadPending = false;
        wantPlay = false;
        currentFailed = true;
        consecutiveFailures++;
        if (audio) {
            try { audio.pause(); } catch (e) { /* ignore */ }
        }
        setPlaying(false);
        markItemError(index, true);
        setStatus(reason + T('music.clickRetrySuffix', '，点击播放重试'), true);

        var total = playableCount();
        if (total > 1 && consecutiveFailures < total) {
            setStatus(reason + T('music.nextSoonSuffix', '，即将尝试下一首…'), true);
            autoNextTimer = setTimeout(function () {
                autoNextTimer = null;
                if (wantPlay) return;
                var n = findPlayable(index, 1);
                if (n < 0) {
                    setStatus(T('music.playFailed', '播放失败，请检查网络后点击播放重试'), true);
                    return;
                }
                loadTrack(n, true, { fromFailure: true });
            }, AUTO_NEXT_DELAY);
        } else if (total > 1) {
            setStatus(T('music.allFailed', '网络异常，播放列表中的曲目都无法播放，请稍后重试'), true);
        }
    }

    function shouldIgnoreError() {
        var src = (audio && (audio.currentSrc || audio.src)) || '';
        var code = (audio && audio.error) ? audio.error.code : 0;
        var now = Date.now();
        if (src === lastErrorSrc && code === lastErrorCode && now - lastErrorAt < ERROR_GUARD_MS) {
            return true;
        }
        lastErrorSrc = src;
        lastErrorCode = code;
        lastErrorAt = now;
        return false;
    }

    function handleSourceFailure() {
        if (!wantPlay) return;
        loadPending = false;
        lastErrorAt = Date.now();
        resumeAt = getPosition();
        if (audio) {
            try { audio.pause(); } catch (e) { /* ignore */ }
        }
        if (tryNextSource()) return;
        failCurrent(T('music.fileUnplayable', '音频文件无法播放'));
    }

    function handleMediaError() {
        if (!wantPlay || !audio) return;
        var code = audio.error ? audio.error.code : 0;
        if (code === 1) return; // 主动切换音频源产生的 abort
        if (shouldIgnoreError()) return;

        loadPending = false;
        resumeAt = getPosition();
        try { audio.pause(); } catch (e) { /* ignore */ }

        if (navigator.onLine === false) {
            waitForNetwork();
            return;
        }

        // 格式不支持 / 解码失败：优先切换备用地址，不建议原地重试
        if (code === 3 || code === 4) {
            if (tryNextSource()) return;
            failCurrent(code === 4
                ? T('music.fileMissing', '音频文件不存在或格式不支持')
                : T('music.decodeFailed', '音频解码失败'));
            return;
        }

        // 网络错误、未知错误：先用备用地址，再按退避时间重试当前地址
        if (tryNextSource()) return;

        if (retryCount < MAX_NETWORK_RETRIES) {
            retryCount++;
            setStatus(T('music.retryCountPrefix', '网络异常，正在重试（') + retryCount + '/' + MAX_NETWORK_RETRIES + T('music.retryCountSuffix', '）…'), true);
            setPlaying(true);
            scheduleRetry(RETRY_DELAYS[retryCount - 1] || 5000);
        } else {
            failCurrent(T('music.multipleRetriesFailed', '网络异常，多次重试仍无法播放'));
        }
    }

    function handleStall() {
        if (!wantPlay) return;
        if (navigator.onLine === false) {
            waitForNetwork();
            return;
        }
        loadPending = false;
        resumeAt = getPosition();
        try { audio.pause(); } catch (e) { /* ignore */ }

        if (tryNextSource()) return;

        if (retryCount < MAX_NETWORK_RETRIES) {
            retryCount++;
            setStatus(T('music.slowReconnectPrefix', '网络较慢，正在重新连接（') + retryCount + '/' + MAX_NETWORK_RETRIES + T('music.retryCountSuffix', '）…'), true);
            setPlaying(true);
            startSource();
        } else {
            failCurrent(T('music.timeout', '网络连接超时'));
        }
    }

    function startWatchdog() {
        if (watchdog) return;
        watchdog = setInterval(function () {
            if (!wantPlay || !audio || audio.seeking) return;
            if (audio.paused && !loadPending) return;
            if (audio.readyState >= 3) return;
            if (Date.now() - lastActivity > STALL_TIMEOUT) {
                touch();
                handleStall();
            }
        }, WATCHDOG_TICK);
    }

    function startSource() {
        if (!audio || !currentTrack || !sources.length) return;
        var url = sources[sourceIndex];
        if (!url) return;

        if (wantPlay && navigator.onLine === false) {
            waitForNetwork();
            return;
        }

        clearRetryTimer();
        touch();
        loadPending = true;
        pendingSeek = resumeAt;
        lastErrorAt = 0;
        lastErrorSrc = '';
        lastErrorCode = -1;
        setStatus(resumeAt > 0.5 ? T('music.resume', '正在恢复播放…') : T('music.loading', '加载中…'));

        try {
            audio.src = url;
            audio.load();
        } catch (e) {
            handleSourceFailure();
            return;
        }

        if (wantPlay) {
            setPlaying(true);
            if (pendingSeek > 0.5) {
                // 等 loadedmetadata 定位后再播放，避免从头开始
            } else {
                playNow();
            }
        } else {
            setPlaying(false);
        }
    }

    function stopCurrent() {
        clearRetryTimer();
        clearAutoNext();
        loadPending = false;
        if (audio) {
            try { audio.pause(); } catch (e) { /* ignore */ }
        }
    }

    function loadTrack(i, autoplay, opts) {
        opts = opts || {};
        var t = playlist[i];
        if (!t) return;

        stopCurrent();
        index = i;
        currentTrack = t;
        sources = trackSources(t);
        sourceIndex = 0;
        retryCount = 0;
        currentFailed = false;
        resumeAt = opts.resumeAt || 0;
        pendingSeek = resumeAt;
        if (!opts.fromFailure) consecutiveFailures = 0;

        if (!sources.length) {
            wantPlay = false;
            setPlaying(false);
            updateMeta();
            setCurrent(i);
            markItemError(i, true);
            setStatus(T('music.noSource', '该曲目暂无音频地址，请检查 data/music.json'), true);
            return;
        }

        wantPlay = !!autoplay;
        updateMeta();
        setCurrent(i);
        markItemError(i, false);
        setPlaying(wantPlay);
        ensureAudio();
        startSource();
    }

    function pausePlayback() {
        wantPlay = false;
        loadPending = false;
        clearRetryTimer();
        clearAutoNext();
        getPosition();
        if (audio) {
            try { audio.pause(); } catch (e) { /* ignore */ }
        }
        setPlaying(false);
        restoreArtist();
    }

    function startPlayback() {
        ensureAudio();
        if (!playlist.length) {
            setStatus(listState === 'loading'
                ? T('music.listLoading', '播放列表正在加载…')
                : T('music.listEmptyCannotPlay', '播放列表为空，无法播放'), true);
            return;
        }
        if (index < 0 || !hasPlayable(index)) {
            var first = firstPlayable();
            if (first < 0) {
                setStatus(T('music.noPlayable', '播放列表中没有可播放的音频'), true);
                return;
            }
            loadTrack(first, true);
            return;
        }

        wantPlay = true;
        if (navigator.onLine === false) {
            waitForNetwork();
            return;
        }
        if (currentFailed || !audio.src || audio.error || audio.readyState === 0) {
            retryCount = 0;
            currentFailed = false;
            loadTrack(index, true, { resumeAt: resumeAt });
            return;
        }
        setPlaying(true);
        if (audio.readyState >= 2) {
            loadPending = false;
            playNow();
        } else {
            startSource();
        }
    }

    function playPause() {
        if (wantPlay) {
            pausePlayback();
        } else {
            startPlayback();
        }
    }

    function next() {
        if (!playlist.length) return;
        clearAutoNext();
        var n = findPlayable(index, 1);
        if (n < 0) {
            setStatus(T('music.noPlayable', '播放列表中没有可播放的音频'), true);
            return;
        }
        loadTrack(n, true);
    }

    function prev() {
        if (!playlist.length) return;
        clearAutoNext();
        var n = findPlayable(index, -1);
        if (n < 0) {
            setStatus(T('music.noPlayable', '播放列表中没有可播放的音频'), true);
            return;
        }
        loadTrack(n, true);
    }

    function seekTo(clientX) {
        if (!audio || !progress) return;
        var d = audio.duration;
        if (!d || !isFinite(d)) return;
        var rect = progress.getBoundingClientRect();
        var ratio = (clientX - rect.left) / rect.width;
        ratio = Math.max(0, Math.min(1, ratio));
        seeking = true;
        try {
            audio.currentTime = ratio * d;
            resumeAt = audio.currentTime;
        } catch (e) { /* ignore */ }
        seeking = false;
        updateProgress();
    }

    function openPanel(on) {
        if (!panel || !fab) return;
        panel.classList.toggle('open', on);
        fab.setAttribute('aria-expanded', String(on));
        fab.setAttribute('aria-label', on ? T('music.close', '收起音乐播放器') : T('music.open', '打开音乐播放器'));
    }

    function wire() {
        if (fab) fab.addEventListener('click', function () { openPanel(!panel.classList.contains('open')); });
        if (playBtn) playBtn.addEventListener('click', playPause);
        if (prevBtn) prevBtn.addEventListener('click', prev);
        if (nextBtn) nextBtn.addEventListener('click', next);
        if (progress) {
            progress.addEventListener('click', function (e) { seekTo(e.clientX); });
            progress.addEventListener('keydown', function (e) {
                if (!audio) return;
                var d = audio.duration || 0;
                if (!d || !isFinite(d)) return;
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                    e.preventDefault();
                    var targetTime = e.key === 'ArrowRight'
                        ? Math.min(d, audio.currentTime + 5)
                        : Math.max(0, audio.currentTime - 5);
                    try {
                        audio.currentTime = targetTime;
                        resumeAt = targetTime;
                    } catch (err) { /* ignore */ }
                }
                updateProgress();
            });
        }

        window.addEventListener('offline', function () {
            if (!wantPlay) return;
            getPosition();
            waitForNetwork();
        });
        window.addEventListener('online', function () {
            if (!wantPlay || !currentTrack || !sources.length) return;
            retryCount = 0;
            setStatus(T('music.networkRestored', '网络已恢复，正在继续播放…'));
            setPlaying(true);
            if (!audio || audio.paused || audio.error || audio.readyState === 0) {
                startSource();
            }
        });
    }

    function saveCache(list) {
        try {
            localStorage.setItem(LIST_CACHE_KEY, JSON.stringify({ v: 1, list: list }));
        } catch (e) { /* 隐私模式 / 存储已满时忽略 */ }
    }

    function readCache() {
        try {
            var raw = localStorage.getItem(LIST_CACHE_KEY);
            if (!raw) return [];
            var data = JSON.parse(raw);
            return normalizePlaylist(data && data.list);
        } catch (e) {
            return [];
        }
    }

    function sameTrack(a, b) {
        if (!a || !b) return false;
        var as = trackSources(a);
        var bs = trackSources(b);
        return (a.title || '') === (b.title || '') && as[0] === bs[0];
    }

    function applyPlaylist(list) {
        if (index >= 0 && currentTrack) {
            var found = -1;
            for (var i = 0; i < list.length; i++) {
                if (sameTrack(currentTrack, list[i])) { found = i; break; }
            }
            if (found < 0) return false; // 正在播放的曲目不在新列表里，保留旧列表避免错位
            playlist = list;
            index = found;
            currentTrack = playlist[found];
            renderList();
            return true;
        }
        playlist = list;
        renderList();
        return true;
    }

    function fetchPlaylist(attempt) {
        attempt = attempt || 1;
        var controller = null;
        var timer = null;
        var opts = { cache: 'no-store' };

        if (typeof AbortController !== 'undefined') {
            controller = new AbortController();
            opts.signal = controller.signal;
            timer = setTimeout(function () {
                try { controller.abort(); } catch (e) { /* ignore */ }
            }, FETCH_TIMEOUT);
        }

        return Promise.resolve().then(function () {
            return fetch(LIST_URL, opts);
        }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        }).then(function (data) {
            if (timer) clearTimeout(timer);
            return data;
        }, function (err) {
            if (timer) clearTimeout(timer);
            if (attempt < FETCH_ATTEMPTS && navigator.onLine !== false) {
                return new Promise(function (resolve) {
                    setTimeout(resolve, 600);
                }).then(function () {
                    return fetchPlaylist(attempt + 1);
                });
            }
            throw err;
        });
    }

    function useFallbackList(reason) {
        var cached = readCache();
        if (cached.length) {
            applyPlaylist(cached);
        } else {
            applyPlaylist(normalizePlaylist(DEFAULT_PLAYLIST));
        }
        listState = 'ready';
        if (window.console && console.warn) {
            console.warn('[music] 播放列表加载失败，已使用本地兜底列表：', reason);
        }
    }

    function load() {
        var cached = readCache();
        if (cached.length) {
            playlist = cached;
            listState = 'ready';
            renderList();
        } else {
            listState = 'loading';
            renderList();
        }

        fetchPlaylist(1).then(function (data) {
            if (!data || !Array.isArray(data.playlist)) {
                throw new Error('music.json 格式不正确');
            }
            var list = normalizePlaylist(data.playlist);
            listState = 'ready';
            saveCache(list);
            applyPlaylist(list);
        }).catch(function (err) {
            if (listState === 'ready' && playlist.length) return;
            useFallbackList(err);
        });
    }

    document.addEventListener('omi:languagechange', function () {
        renderList();
        setPlaying(wantPlay);
        openPanel(panel ? panel.classList.contains('open') : false);
        if (!playlist[index]) updateMeta();
    });

    setPlaying(false);
    openPanel(false);
    updateMeta();
    wire();
    ensureAudio();
    startWatchdog();
    load();
})();
