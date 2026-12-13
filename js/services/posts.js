/** Shared repository: live API -> static JSON -> last successful local cache. */
(function () {
    'use strict';

    var CACHE_KEY = 'omiblog_z';
    var EN_URL = 'data/posts-en.json';
    var TIMEOUT_MS = 8000;
    var pending = null;
    var enPending = null;

    async function requestJson(url) {
        var controller = new AbortController();
        var timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
        try {
            var response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return await response.json();
        } finally {
            clearTimeout(timer);
        }
    }

    async function fetchPosts(url) {
        var data = await requestJson(url);
        if (!data || !Array.isArray(data.posts)) throw new Error('Invalid posts format');
        return data;
    }

    function loadEnglish() {
        if (!enPending) {
            enPending = requestJson(EN_URL)
                .then(function (data) {
                    var posts = data && data.posts;
                    return posts && typeof posts === 'object' ? data : null;
                })
                .catch(function () { return null; });
        }
        return enPending;
    }

    function localize(data, english) {
        if (!data || !window.OmiI18n || !window.OmiI18n.isEnglish() || !english) return data;
        var table = english.posts || {};
        var posts = (data.posts || []).map(function (post) {
            var translated = table[String(post.id)];
            if (!translated) return post;
            var merged = {};
            Object.keys(post).forEach(function (key) { merged[key] = post[key]; });
            if (typeof translated.title === 'string' && translated.title) merged.title = translated.title;
            if (typeof translated.content === 'string') merged.content = translated.content;
            if (Array.isArray(translated.tags)) merged.tags = translated.tags.slice();
            return merged;
        });
        var output = {};
        Object.keys(data).forEach(function (key) { output[key] = data[key]; });
        output.posts = posts;
        return output;
    }

    function readCache() {
        try {
            var posts = JSON.parse(localStorage.getItem(CACHE_KEY));
            if (Array.isArray(posts)) return { posts: posts };
        } catch (error) {}
        return { posts: [] };
    }

    function cachePosts(data) {
        try {
            var serialized = JSON.stringify(data.posts);
            // Avoid a storage-event/refetch loop between open tabs.
            if (localStorage.getItem(CACHE_KEY) !== serialized) {
                localStorage.setItem(CACHE_KEY, serialized);
            }
        } catch (error) {}
        return data;
    }

    function load() {
        if (!pending) {
            pending = fetchPosts('/api/posts-data')
                .catch(function () { return fetchPosts('data/posts.json'); })
                .then(cachePosts)
                .then(function (data) {
                    if (window.OmiI18n && window.OmiI18n.isEnglish()) {
                        return loadEnglish().then(function (english) {
                            return localize(data, english);
                        });
                    }
                    // Warm the translation cache without delaying the Chinese page.
                    loadEnglish();
                    return data;
                })
                .catch(function (error) {
                    console.warn('Cannot load posts; using local cache:', error.message);
                    if (window.OmiI18n && window.OmiI18n.isEnglish()) {
                        return loadEnglish().then(function (english) {
                            return localize(readCache(), english);
                        });
                    }
                    loadEnglish();
                    return readCache();
                })
                .finally(function () { pending = null; });
        }
        return pending;
    }

    window.OmiBlog = window.OmiBlog || {};
    window.OmiBlog.posts = Object.freeze({ load: load, cacheKey: CACHE_KEY });
})();
