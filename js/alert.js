/**
 * Omiaちゃん Blog — 主脚本 v6.0
 * ==============================
 * 背景：雫API (api.imlazy.ink)
 * 数据：data/posts.json（GitHub 托管，每日更新）
 * 评论：文章阅读页（read.html）底部，登录后参与（js/comments.js）
 * 访客：localStorage 本地存储
 * 首页与文章索引
 */
(function() {
    'use strict';

    function T(key, fallback) {
        return window.OmiI18n ? window.OmiI18n.t(key, fallback) : fallback;
    }

    // ========== 常量 ==========
    var IMG_API_WIDE = '/api/bg';
    var BG_TICK = 60000;
    var API_TIMEOUT = 8000;

    // ========== 全局态 ==========
    var g_postHeap = [];
    var bgLooper = null;
    var g_currentBgSrc = null;
    var g_currentBgIsApi = false;
    var g_apiStatusState = 'checking';
    var watchingId = null;
    var g_selectedTags = []; // 标签筛选（与搜索联动）

    // ========== DOM 缓取 ==========
    function $(s) { return document.querySelector(s); }
    function $$(s) { return document.querySelectorAll(s); }

    var E = {
        // 背景
        bgLayer:        $('#bgLayer'),
        // Toast
        toast:          $('#toastContainer'),
        // 顶栏
        apiDot:         $('#apiStatusDot'),
        apiLabel:       $('#apiStatusText'),
        // 博客
        blogList:       $('#blogList'),
        blogEmpty:      $('#blogEmpty'),
        blogSearch:     $('#blogSearch'),
        tagFilter:      $('#blogTagFilter'),
        // 状态栏
        visitorCount:   $('#visitorCount'),
        // 详情弹窗
        detailModal:    $('#blogDetailModal'),
        detailTitle:    $('#detailTitle'),
        detailContent:  $('#detailContent'),
        detailTags:     $('#detailTags'),
        detailImgWrap:  $('#detailImageWrapper'),
        detailShareBtn: $('#detailShareBtn')
    };

    // ========== 工具 ==========
    function _safeHTML(s) { var d = document.createElement('div'); d.textContent = s; return d.innerHTML; }
    function _safeAttr(s) { return s.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

    // 兼容 images 数组 / 单字符串 / 旧 images1 字段
    function _imgList(b) {
        var out = [];
        if (Array.isArray(b.images)) out = out.concat(b.images);
        else if (b.image || b.images) out.push(b.image || b.images);
        if (b.images1) out.push(b.images1);
        return out.filter(function(x){ return typeof x === 'string' && x.trim(); });
    }
    // The index uses small covers. Full-size attachments remain in the reader.
    var covers = {
        1: 'hello.webp', 2: 'earth.webp', 3: 'linux.svg',
        4: 'paper.svg', 5: 'school.svg', 6: 'rating.webp',
        7: 'messages.svg', 8: 'code.svg', 9: 'desk.webp'
    };

    function _cover(post) {
        var file = covers[post.id];
        var src = file ? 'images/covers/' + file : _imgList(post)[0] || 'images/covers/paper.svg';
        return '<div class="post-cover"><img loading="lazy" src="' + _safeAttr(src) + '" alt=""></div>';
    }

    function _debounce(fn, ms) {
        var t;
        return function() { var c=this, a=arguments; clearTimeout(t); t=setTimeout(function(){fn.apply(c,a);}, ms); };
    }

    function _shake(el) {
        if (!el) return;
        el.style.animation = 'none'; void el.offsetWidth;
        el.style.animation = 'shake 0.5s ease';
        setTimeout(function(){ el.style.animation = ''; }, 500);
    }

    // ========== Toast ==========
    function _pop(msg, type) {
        type = type || 'info';
        var el = document.createElement('div');
        el.className = 'toast-item toast-' + type;
        el.textContent = msg;
        E.toast.appendChild(el);
        setTimeout(function() {
            el.style.animation = 'toastOut 0.35s ease forwards';
            setTimeout(function(){ el.remove(); }, 350);
        }, 2800);
    }

    // ========== 背景 (雫API) ==========
    var FALLBACK_BG = ['images/初音未来.png','images/149550853_p0.png','images/哥伦比亚.jpg','images/我推的孩子.jpg','images/火花.jpg','images/庄方宜.jpg'];
    var _fallbackIdx = 0;  // 本地轮播指针
    var previousArt = [];

    function _setApiStatus(state) {
        if (!E.apiDot || !E.apiLabel) return;
        g_apiStatusState = state || 'checking';
        E.apiDot.classList.remove('connected', 'fallback');
        E.apiLabel.classList.remove('connected', 'fallback');
        if (state === 'online') {
            E.apiDot.classList.add('connected');
            E.apiLabel.classList.add('connected');
            E.apiLabel.textContent = T('api.online', '雫API在线');
        } else if (state === 'fallback') {
            E.apiDot.classList.add('fallback');
            E.apiLabel.classList.add('fallback');
            E.apiLabel.textContent = T('api.fallback', '本地壁纸');
        } else if (state === 'checking') {
            E.apiLabel.textContent = T('topbar.apiChecking', '雫API检测中');
        } else {
            E.apiLabel.textContent = T('api.offline', '离线');
        }
    }

    function _setBg(src, image, back) {
        if (!back && g_currentBgSrc && src !== g_currentBgSrc) {
            previousArt.push({src: g_currentBgSrc, image: E.bgLayer.firstElementChild});
            if (previousArt.length > 3) previousArt.shift();
        }
        g_currentBgSrc = src;
        g_currentBgIsApi = !!image;
        if (image) E.bgLayer.replaceChildren(image);
        else E.bgLayer.replaceChildren();
        const local = src === FALLBACK_BG[0] ? 'images/covers/summer.webp' :
            src === FALLBACK_BG[1] ? 'images/covers/hello.webp' : src;
        E.bgLayer.style.backgroundImage = image ? 'none' : 'url("' + local + '")';
        if (!image) {
            _fallbackIdx = FALLBACK_BG.indexOf(src);
            try { sessionStorage.setItem('last-local-art', String(_fallbackIdx)); } catch (error) {}
        }
        _setApiStatus(image ? 'online' : 'fallback');
        _updateWallpaperInfo();
    }

    function _tryApiBg() {
        return new Promise(function (resolve) {
            const img = new Image();
            img.alt = '';
            const timer = setTimeout(function () { finish(null); }, API_TIMEOUT);
            function finish(result) {
                clearTimeout(timer);
                img.onload = img.onerror = null;
                resolve(result);
            }
            img.onload = function () { finish(img); };
            img.onerror = function () { finish(null); };
            img.src = IMG_API_WIDE + '?_t=' + Date.now();
        });
    }

    function _scheduleArt() {
        clearInterval(bgLooper);
        bgLooper = setInterval(function () {
            if (!document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) _refreshArt();
        }, BG_TICK);
    }

    async function _refreshArt(initial) {
        const next = $('#nextArt');
        if (next.disabled) return;
        next.disabled = $('#prevArt').disabled = true;
        next.setAttribute('aria-busy', 'true');
        _setApiStatus('checking');
        const image = await _tryApiBg();
        if (image) {
            _setBg(image.src, image);
        } else {
            if (!initial) _fallbackIdx = (_fallbackIdx + 1) % FALLBACK_BG.length;
            _setBg(FALLBACK_BG[_fallbackIdx], null);
        }
        next.disabled = $('#prevArt').disabled = false;
        next.removeAttribute('aria-busy');
        _scheduleArt();
    }

    function _startBgLoop() {
        try {
            const last = Number(sessionStorage.getItem('last-local-art') || -1);
            if (Number.isInteger(last) && last >= 0) _fallbackIdx = (last + 1) % FALLBACK_BG.length;
        } catch (error) {}
        _setBg(FALLBACK_BG[_fallbackIdx], null);
        $('#prevArt').addEventListener('click', function () {
            const last = previousArt.pop();
            if (last) {
                _setBg(last.src, last.image, true);
            } else {
                _fallbackIdx = (_fallbackIdx + FALLBACK_BG.length - 1) % FALLBACK_BG.length;
                _setBg(FALLBACK_BG[_fallbackIdx], null);
            }
            _scheduleArt();
        });
        $('#nextArt').addEventListener('click', function () { _refreshArt(); });
        $('#viewArt').addEventListener('click', window.openCurrentWallpaper);
        _refreshArt(true);
    }

    // ========== 壁纸信息展示 ==========
    var WALLPAPER_NAME_KEYS = {
        '初音未来.png': 'wallpaper.names.summer',
        '哥伦比亚.jpg': 'wallpaper.names.columbia',
        '我推的孩子.jpg': 'wallpaper.names.oshiNoKo',
        '火花.jpg': 'wallpaper.names.spark',
        '庄方宜.jpg': 'wallpaper.names.zhuangFangyi'
    };

    function _wallpaperDisplayName(src) {
        var fileName = src.split('/').pop().split('?')[0];
        try { fileName = decodeURIComponent(fileName); } catch (error) {}
        var nameKey = WALLPAPER_NAME_KEYS[fileName];
        if (nameKey) fileName = T(nameKey, fileName);
        if (fileName.length > 28) fileName = fileName.slice(0, 25) + '...';
        return fileName;
    }

    function _updateWallpaperInfo() {
        var infoEl = document.getElementById('wallpaperInfo');
        if (!infoEl) return;
        if (g_currentBgSrc) {
            var label = g_currentBgIsApi ? T('wallpaper.api', '雫API') : T('wallpaper.local', '本地壁纸');
            var fileName = _wallpaperDisplayName(g_currentBgSrc);
            infoEl.textContent = g_currentBgIsApi ? label : label + ' | ' + fileName;
            infoEl.title = g_currentBgSrc;
        } else {
            infoEl.textContent = T('wallpaper.waiting', '等待加载...');
            infoEl.title = '';
        }
    }

    // 点击状态栏壁纸信息可打开原图
    window.openCurrentWallpaper = function() {
        if (g_currentBgSrc) {
            window.openLightbox(g_currentBgSrc);
        }
    };

    // ========== 数据层 ==========
    // 博客数据：从 data/posts.json 加载（GitHub 托管）
    var BOX_KEY = window.OmiBlog.posts.cacheKey;
    var EYE_KEY = 'kaze_count';
    var EYE_FLAG = 'kaze_flag';

    var g_logo = null;

    function _applyLogo(logo) {
        if (!logo) return;
        g_logo = logo;
        document.querySelectorAll('.topbar-logo, .profile-image').forEach(function(el) {
            el.src = logo;
        });
        var favicon = document.querySelector('link[rel="icon"]');
        if (favicon) favicon.href = logo;
    }

    function _loadPosts() {
        return window.OmiBlog.posts.load().then(function (data) {
            if (data.logo) _applyLogo(data.logo);
            g_postHeap = data.posts.slice().sort(function (a, b) {
                return String(b.date || '').localeCompare(String(a.date || ''));
            });
        });
    }

    // ========== 实时访客心跳 ==========
    var VISITOR_API = '/api/visitors/heartbeat';
    var HEARTBEAT_MS = 30000; // 30秒一次心跳

    function _getSessionId() {
        var id = sessionStorage.getItem('visitor_sid');
        if (!id) {
            id = 'v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
            sessionStorage.setItem('visitor_sid', id);
        }
        return id;
    }

    function _sendHeartbeat() {
        try {
            var data = {
                sessionId: _getSessionId(),
                page: location.pathname,
                referrer: document.referrer || ''
            };
            // 优先使用 sendBeacon（不阻塞页面卸载），降级到 fetch
            if (navigator.sendBeacon) {
                var blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
                navigator.sendBeacon(VISITOR_API, blob);
            } else {
                fetch(VISITOR_API, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(data),
                    keepalive: true
                }).catch(function(){});
            }
        } catch(e) {}
    }

    function _startHeartbeat() {
        _sendHeartbeat();
        setInterval(_sendHeartbeat, HEARTBEAT_MS);
        // 用户切回标签页时立即上报
        document.addEventListener('visibilitychange', function() {
            if (!document.hidden) _sendHeartbeat();
        });
    }

    // ========== 访客计数 ==========
    function _eyeBump() {
        var c = 0;
        // Storage may be disabled; the rest of the page must still initialize.
        try {
            c = parseInt(localStorage.getItem(EYE_KEY),10)||0;
            if (!sessionStorage.getItem(EYE_FLAG)) { c++; localStorage.setItem(EYE_KEY,'' + c); sessionStorage.setItem(EYE_FLAG,'1'); }
        } catch (error) {}
        _eyeShow(c);
    }
    function _eyeShow(v) {
        if (E.visitorCount) { var n = typeof v==='number'?v:(parseInt(localStorage.getItem(EYE_KEY),10)||0); E.visitorCount.textContent = n; }
    }
    window._resetEye = function() { localStorage.setItem(EYE_KEY,'0'); _eyeShow(0); _pop(T('count.reset', '计数已归零'), 'success'); };

    // ========== 弹窗 ==========
    window.openModal = function(id) {
        var m=document.getElementById(id); if(!m)return;
        m.classList.remove('hidden'); document.body.style.overflow='hidden';
        var inp=m.querySelector('input:not([type="hidden"])'); if(inp)setTimeout(function(){inp.focus();},150);
    };
    window.closeModal = function(id) {
        var m=document.getElementById(id); if(!m)return;
        m.classList.add('hidden'); document.body.style.overflow='';
        if(id==='blogDetailModal'){
            if(E.detailTitle) E.detailTitle.textContent='';
            if(E.detailContent) E.detailContent.innerHTML='';
            if(E.detailTags) E.detailTags.innerHTML='';
            if(E.detailImgWrap){ E.detailImgWrap.innerHTML=''; E.detailImgWrap.classList.add('hidden'); }
            watchingId = null;
        }
    };

    function _backdropClick(e) { if(e.target.classList.contains('modal'))window.closeModal(e.target.id); }

    // ========== 导航 ==========
    function _wireNav() {
        var btns=$$('.sidebar-btn[data-panel]'), panes=$$('.content-panel'), content=$('#mainContent');
        $('#heroAbout').addEventListener('click', function () {
            $('[data-panel="about"]').click();
            content.scrollIntoView({ block: 'start' });
        });
        btns.forEach(function(b){
            b.addEventListener('click',function(){
                if(this.classList.contains('disabled')||this.disabled)return;
                btns.forEach(function(x){x.classList.remove('active');x.removeAttribute('aria-current');});
                this.classList.add('active');this.setAttribute('aria-current','page');
                var tid=this.dataset.panel;
                panes.forEach(function(p){p.classList.remove('active');});
                var t=document.getElementById(tid);
                if(t){t.classList.add('active');t.style.animation='none';void t.offsetWidth;t.style.animation='';}
                if (content.getBoundingClientRect().top < 0) content.scrollIntoView({ block: 'start' });
            });
        });
    }

    // ========== 博客渲染 ==========
    function _paintTagFilter() {
        if (!E.tagFilter) return;
        $('#filterCount').textContent = g_selectedTags.length || '';
        var map = Object.create(null);
        g_postHeap.forEach(function(b){
            (Array.isArray(b.tags) ? b.tags : []).forEach(function(t){ map[t] = (map[t] || 0) + 1; });
        });
        var tags = Object.keys(map).sort(function(a,b){ return (map[b] - map[a]) || a.localeCompare(b); });
        var h = '<button type="button" class="filter-chip' + (g_selectedTags.length === 0 ? ' active' : '') + '" data-tag="">' + _safeHTML(T('blog.allTags', '全部')) + '</button>';
        tags.forEach(function(t){
            var on = g_selectedTags.indexOf(t) !== -1;
            h += '<button type="button" class="filter-chip' + (on ? ' active' : '') + '" data-tag="' + _safeAttr(t) + '">' + _safeHTML(t) + '</button>';
        });
        E.tagFilter.innerHTML = h;
        E.tagFilter.querySelectorAll('button').forEach(function (chip) {
            chip.setAttribute('aria-pressed', String(chip.classList.contains('active')));
        });
    }

    function _paintPosts() {
        var s = E.blogSearch ? E.blogSearch.value.trim().toLowerCase() : '';
        var f = g_postHeap;
        if (s) f = f.filter(function(b){return ~b.title.toLowerCase().indexOf(s)||~b.content.toLowerCase().indexOf(s)||(Array.isArray(b.tags) && b.tags.some(function(t){return ~t.toLowerCase().indexOf(s);}));});
        if (g_selectedTags.length) f = f.filter(function(b){
            return g_selectedTags.every(function(t){ return Array.isArray(b.tags) && b.tags.indexOf(t) !== -1; });
        });

        $('#postCount').textContent = f.length;
        E.blogList.innerHTML = '';
        if (!f.length) { E.blogList.style.display='none'; E.blogEmpty.classList.remove('hidden'); E.blogEmpty.querySelector('.empty-subtitle').textContent=(s||g_selectedTags.length)?T('blog.noResults','没有匹配的结果…'):T('blog.comingSoon','敬请期待新文章~'); return; }
        E.blogList.style.display=''; E.blogEmpty.classList.add('hidden');

        f.forEach(function(b){
            var card=document.createElement('article'); card.className='blog-card'; card.dataset.blogId=b.id;
            var tagsH=(Array.isArray(b.tags) ? b.tags : []).map(function(t){return'<span class="blog-tag">'+_safeHTML(t)+'</span>';}).join('');
            var url = 'read.html?post=' + encodeURIComponent(b.id);
            card.innerHTML = _cover(b) +
                '<div class="blog-date"><time>' + _safeHTML(b.date) + '</time></div>' +
                '<h3 class="blog-card-title"><a href="' + url + '">' + _safeHTML(b.title) + '</a></h3>' +
                '<div class="blog-body"><p>' + _safeHTML(b.content.trim()) + '</p></div>' +
                '<div class="blog-tags-row">' + tagsH + '</div>' +
                '<button type="button" class="read-more" aria-expanded="false" data-action="expand">' +
                _safeHTML(T('blog.readMore', '展开阅读 ↓')) + '</button>';
            var img = card.querySelector('img');
            img.addEventListener('error', function () { this.src = 'images/covers/paper.svg'; }, { once: true });
            E.blogList.appendChild(card);
        });
    }

    function _cardClick(e) {
        // "展开阅读" 按钮 —— 内联展开/收起（不跳转）
        var rm = e.target.closest('.read-more');
        if (rm) {
            e.stopPropagation();
            var card = rm.closest('.blog-card');
            if (!card) return;
            var body = card.querySelector('.blog-body');
            var isExpanded = card.classList.contains('expanded');
            rm.setAttribute('aria-expanded', String(!isExpanded));
            if (isExpanded) {
                card.classList.remove('expanded');
                rm.setAttribute('data-action', 'expand');
                rm.textContent = T('blog.readMore', '展开阅读 ↓');
                if (body) body.scrollTop = 0;
            } else {
                card.classList.add('expanded');
                rm.setAttribute('data-action', 'collapse');
                rm.textContent = T('blog.showLess', '收起内容 ↑');
            }
            return;
        }
        // 点击博客卡片 → 跳转阅读页
        var c=e.target.closest('.blog-card'); if(!c)return;
        if(e.target.closest('button, a') || String(window.getSelection()))return;
        var id=parseInt(c.dataset.blogId,10);
        if(id) location.href = 'read.html?post=' + id;
    }

    // ========== 灯箱 ==========
    window.openLightbox = function(src) { var ex=document.querySelector('.lightbox-overlay'); if(ex)ex.remove(); var o=document.createElement('div'); o.className='lightbox-overlay'; o.innerHTML='<img src="'+_safeAttr(src)+'" alt="'+_safeAttr(T('lightbox.alt','放大查看'))+'">'; o.addEventListener('click',function(){o.remove();}); document.body.appendChild(o); };

    // ========== storage 事件 ==========
    function _onStoreChange(evt) {
        if(!evt.key)return;
        switch(evt.key){
            case BOX_KEY: _loadPosts().then(function(){ _paintTagFilter(); _paintPosts(); }); break;
            case EYE_KEY: _eyeShow(null); break;
        }
    }

    // ========== 语言切换 ==========
    function _onLanguageChange() {
        _setApiStatus(g_apiStatusState);
        _updateWallpaperInfo();
        g_selectedTags = [];
        if (E.blogSearch) E.blogSearch.value = '';
        _loadPosts().then(function () {
            _paintTagFilter();
            _paintPosts();
        });
    }

    // ========== 事件绑线 ==========
    function _wireItUp() {
        _wireNav();

        E.blogSearch.addEventListener('input', _debounce(_paintPosts, 300));
        E.blogList.addEventListener('click', _cardClick);
        if (E.tagFilter) {
            var toggle = $('.filter-toggle');
            toggle.addEventListener('click', function () {
                E.tagFilter.hidden = !E.tagFilter.hidden;
                toggle.setAttribute('aria-expanded', String(!E.tagFilter.hidden));
            });
            E.tagFilter.addEventListener('click', function(e){
                var chip = e.target.closest('.filter-chip');
                if (!chip) return;
                var tag = chip.dataset.tag;
                if (!tag) g_selectedTags = [];
                else {
                    var idx = g_selectedTags.indexOf(tag);
                    if (idx === -1) g_selectedTags.push(tag);
                    else g_selectedTags.splice(idx, 1);
                }
                var index = Array.from(E.tagFilter.children).indexOf(chip);
                _paintTagFilter();
                E.tagFilter.children[index].focus({ preventScroll: true });
                _paintPosts();
            });
        }
        E.detailShareBtn.addEventListener('click', function(){
            if(!watchingId)return;
            var link=location.origin+location.pathname.replace(/[^/]*$/,'')+'read.html?post='+watchingId;
            navigator.clipboard.writeText(link).then(function(){_pop(T('toast.linkCopied','链接已复制'),'success');}).catch(function(){_pop(T('toast.copyFailed','复制失败'),'error');});
        });
        $$('.modal').forEach(function(m){ m.addEventListener('click', _backdropClick); });

        window.addEventListener('keydown', function(e){
            if(e.key==='Escape'){
                var lightbox = $('.lightbox-overlay');
                if (lightbox) { lightbox.remove(); return; }
                if (!E.tagFilter.hidden && E.tagFilter.contains(document.activeElement)) {
                    $('.filter-toggle').click();
                    $('.filter-toggle').focus();
                }
                if(E.detailModal&&!E.detailModal.classList.contains('hidden'))window.closeModal('blogDetailModal');
            }
        });

        window.addEventListener('storage', _onStoreChange, false);
        document.addEventListener('omi:languagechange', _onLanguageChange);

        // 读取 URL 参数：?post=xxx 跳转到阅读页
        var params=new URLSearchParams(location.search);
        var pp=params.get('post'); if(pp){ location.replace('read.html?post='+encodeURIComponent(pp)); return; }
    }

    // ========== 入口 ==========
    async function _kickstart() {
        _startBgLoop();
        _updateWallpaperInfo();
        _eyeBump();
        _wireItUp();
        _startHeartbeat();

        // 加载博客数据（从 JSON 文件）
        await _loadPosts();
        _paintTagFilter();
        _paintPosts();
    }

    window.addEventListener('DOMContentLoaded', async function() {
        document.body.classList.add('loaded');
        await _kickstart();

    });

    // ========== 暴露全局 ==========
    window.openModal = window.openModal;
    window.closeModal = window.closeModal;
    window.openLightbox = window.openLightbox;
    window._resetEye = window._resetEye;

})();
