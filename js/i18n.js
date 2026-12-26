/**
 * Omiaちゃん Blog — 中英文切换
 * ============================
 * - 默认中文；点击右上角 EN 按钮切换英文，选择保存在 localStorage。
 * - 静态文案通过 data-i18n / data-i18n-html / data-i18n-placeholder /
 *   data-i18n-title / data-i18n-aria-label 标记。
 * - 动态文案通过 OmiI18n.t(key, fallback) 获取；切换语言后触发
 *   document 的 omi:languagechange 事件，各模块据此重新渲染。
 */
(function () {
    'use strict';

    var STORAGE_KEY = 'omiblog_lang';
    var root = document.documentElement;
    var current = 'zh';
    var listeners = [];
    var saved = new WeakMap();

    var EN = {
        // ---------- 通用 ----------
        'common.close': 'Close',
        'common.cancel': 'Cancel',
        'common.backHome': 'Back to home',
        'common.login': 'Log in',
        'common.logout': 'Log out',
        'common.register': 'Sign up',
        'common.copyLink': 'Copy link',
        'common.copied': 'Copied',
        'common.loading': 'Loading…',
        'common.comments': 'Comments',
        'common.retry': 'Retry',

        // ---------- 语言按钮 ----------
        'lang.switchToEnglish': 'Switch to English',
        'lang.switchToChinese': '切换到中文',
        'lang.en': 'EN',
        'lang.zh': '中文',

        // ---------- 页面 / 顶栏 ----------
        'page.homeTitle': "Yu Sun's Blog",
        'page.readTitle': "Reading — Omia-chan's Blog",
        'topbar.title': "Yu Sun's Blog",
        'topbar.toolbar': 'Toolbar',
        'topbar.apiStatus': 'API connection status',
        'topbar.apiChecking': 'Checking Shizuku API',
        'theme.switch': 'Switch theme',
        'theme.light': 'Light theme',
        'theme.dark': 'Dark theme',
        'theme.lightShort': 'Light',
        'theme.darkShort': 'Dark',
        'hero.label': 'Site introduction',
        'hero.subtitle': 'My name is <strong>Yu Sun</strong>',
        'hero.bio': 'Code, maimai, and everyday life.',
        'hero.prev': 'Previous wallpaper',
        'hero.next': 'Refresh Shizuku wallpaper',
        'blog.filters': 'Filter',
        'wallpaper.names.summer': 'Miku.png',

        // ---------- 侧栏 ----------
        'sidebar.label': 'Navigation',
        'sidebar.blog': 'Blog',
        'sidebar.projects': 'Projects',
        'sidebar.friends': 'Friends',
        'sidebar.about': 'About me',

        // ---------- 博客 ----------
        'blog.heading': 'A few notes',
        'blog.searchPlaceholder': 'Search',
        'blog.searchAria': 'Search posts',
        'blog.filterAria': 'Filter by tag',
        'blog.listAria': 'Blog posts',
        'blog.emptyTitle': 'Nothing here',
        'blog.emptySubtitle': 'The site owner is writing new posts…',
        'blog.noResults': 'No matching results…',
        'blog.comingSoon': 'New posts are on the way…',
        'blog.allTags': 'All',
        'blog.readMore': 'Read more ↓',
        'blog.showLess': 'Show less ↑',
        'blog.cardTitle': 'Click to read the full article',
        'blog.imageAlt': 'Click to read the full article',
        'lightbox.alt': 'View larger image',

        // ---------- 项目 ----------
        'projects.heading': 'Projects',
        'projects.viewDetails': 'View details',
        'projects.todo.desc': 'Written in C, simple and practical; more features are on the way.',
        'projects.todo.tag1': 'C',
        'projects.todo.tag2': 'CLI tool',
        'projects.todo.tag3': 'To-do list',
        'projects.charge.desc': 'A project that automatically finds a power bank when your battery runs low.',
        'projects.charge.tag1': 'C',
        'projects.charge.tag2': 'C++',
        'projects.charge.tag3': 'Python',
        'projects.nanox.desc': 'A C++ compiler that blends nano and vim. It supports compiling, debugging, and running C and C++ code, and feels right at home for nano and vim users.',
        'projects.nanox.tag1': 'C++',
        'projects.nanox.tag2': 'Compiler',
        'projects.nanox.tag3': 'Developer tool',
        'projects.news.desc': 'A Class Widgets 2 news reader widget for the desktop that shows domestic and international news, built with Python + QML.',
        'projects.news.tag1': 'Python',
        'projects.news.tag2': 'QML',
        'projects.news.tag3': 'Desktop widget',
        'projects.web.desc': 'A graphical to-do tool built with front-end technologies and TypeScript. Add, delete, and categorize tasks; the current version also includes AI features.',
        'projects.web.tag1': 'HTML',
        'projects.web.tag2': 'CSS',
        'projects.web.tag3': 'JavaScript',
        'projects.web.tag4': 'Python',

        // ---------- 友链 ----------
        'friends.heading': 'Friends',
        'friends.guideTitle': 'How to add a friend link',
        'friends.guideSubtitle': 'Learn how to apply for a friend link →',
        'friends.blogTag': 'Blog',
        'friends.cardTitle': 'Dimensional Rift — seasonal anime chat and watch notes',
        'friends.pageTitle': "Friend Links — Omia-chan's Blog",
        'friends.pageHeading': 'How to add a friend link',
        'friends.intro': 'Welcome to apply for a friend link! Please read the notes below carefully before applying.',
        'friends.requirementsTitle': 'Friend link requirements',
        'friends.req1': 'The site should focus on <strong>personal blogs, anime, or technology</strong>.',
        'friends.req2': 'Content <strong>must not contain politically sensitive material</strong>, such as political ads or commentary.',
        'friends.req3': 'Content should be <strong>healthy and positive</strong>, free of illegal or harmful information.',
        'friends.req4': 'The site should have some <strong>traffic and activity</strong>; avoid long periods without updates.',
        'friends.req5': 'Friend links <strong>may include NSFW content</strong>, but please note it in the description.',
        'friends.addTitle': 'How to apply',
        'friends.step1': 'Send an email to <code>15157706990shanyu@gmail.com</code> with the subject <strong>"Friend Link Application"</strong>.',
        'friends.step2': 'Please include your <strong>friend site URL and avatar URL</strong> in the email.',
        'friends.step3': 'Review usually takes <strong>2–3 days</strong>. Once approved, we will contact you and add your link to the list.',
        'friends.send': 'Send friend link request',
        'friends.mySite': 'My website: ',
        'friends.avatarUrl': 'Avatar URL: ',
        'friends.backHome': 'Back to home',
        'friends.backHomeText': '← Back to home',
        'friends.home': 'Home',

        // ---------- 关于 ----------
        'about.heading': 'About me',
        'about.intro': "Hello, I'm <strong>Yu Sun</strong>, a vocational high-school student who writes code and a fan of anime and games (yes, a full-time homebody).",
        'about.tag.code': 'Coding',
        'about.tag.maimai': 'maimai DX',
        'about.tag.band': 'Band anime',
        'about.tag.drink': 'Monster Energy',
        'about.tag.delta': 'Delta Force',
        'about.more': 'Click to learn more about me',
        'about.stackTitle': 'Tech stack',
        'about.stackNote': 'These are the tools and languages I use right now.',
        'about.licenseTitle': 'License',
        'about.licenseText': 'All original content on this site is licensed under the <a href="https://github.com/sunZshanY/sunZshanY.github.io/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License</a> (CC BY-NC-SA 4.0).',
        'about.licenseSummary': "This means you are free to share and adapt the content, but you must:<br />① Give appropriate credit (name the original author, Yu Sun)<br />② Not use it for commercial purposes<br />③ Share any adaptations under the same license",

        // ---------- 页脚 / 状态栏 ----------
        'footer.loading': 'Loading…',
        'footer.visitors': 'Visitors: ',
        'footer.icpMoe': 'Moe ICP No. 20266671',
        'footer.icpFake': 'Fake ICP No. 1202648',
        'wallpaper.view': 'Click to view the original',
        'wallpaper.api': 'Shizuku API',
        'wallpaper.local': 'Local wallpaper',
        'wallpaper.waiting': 'Loading…',
        'wallpaper.names.columbia': 'Colombia.jpg',
        'wallpaper.names.oshiNoKo': 'Oshi no Ko.jpg',
        'wallpaper.names.spark': 'Spark.jpg',
        'wallpaper.names.zhuangFangyi': 'Zhuang Fangyi.jpg',
        'api.online': 'Shizuku API online',
        'api.fallback': 'Local wallpaper',
        'api.offline': 'Offline',
        'count.reset': 'Counter reset',
        'toast.linkCopied': 'Link copied',
        'toast.copyFailed': 'Copy failed',

        // ---------- 博客详情弹窗 ----------
        'detail.title': 'Post details',
        'detail.copy': 'Copy link',
        'detail.close': 'Close',

        // ---------- 个人介绍弹窗 ----------
        'intro.title': 'About me',
        'intro.basic': 'Basic info',
        'intro.name': '<strong>Name:</strong> Yu Sun',
        'intro.gender': '<strong>Gender:</strong> Male',
        'intro.identity': '<strong>Identity:</strong> Vocational high-school student / programming enthusiast / gamer',
        'intro.attribute': '<strong>Attribute:</strong> Pure slut &amp; Turing',
        'intro.status': '<strong>Status:</strong> Rolling log',
        'intro.dream': '<strong>Dream:</strong> Keep improving my skills and channel Turing himself',
        'intro.interests': 'Interests',
        'intro.code': '<strong>Coding</strong> — I love coding BTW',
        'intro.tomboy': '<strong>Tomboys and femboys</strong> — I like both',
        'intro.delta': '<strong>Delta Force</strong> — I only play All-Out Warfare',
        'intro.maimai': '<strong>maimai DX</strong> — See you at the arcade on weekends',
        'intro.band': '<strong>Band anime</strong> — Bocchi the Rock!, BanG Dream!, Girls Band Cry...',
        'intro.monster': '<strong>Monster Energy</strong> — Black Monster is great; Pink Monster is a letdown',
        'intro.games': 'Games',
        'intro.bluearchive': '<strong>Blue Archive</strong>&ensp; — A Shiroko fan',
        'intro.maimaiRating': 'maimai DX <del>rating: 13417</del> awmc',
        'intro.deltaGame': '<strong>Delta Force</strong>&ensp; All-Out Warfare only',
        'intro.tags': 'Mystery tags',
        'intro.sys': 'Currently daily-driving Debian 13',
        'intro.algo': 'Learning algorithms',
        'intro.contact': 'Contact me',
        'intro.footer': '— Please take care of meow!',

        // ---------- 音乐播放器 ----------
        'music.notPlaying': 'Nothing playing',
        'music.startHint': 'Pick a track below to start',
        'music.progress': 'Playback progress',
        'music.prev': 'Previous track',
        'music.next': 'Next track',
        'music.play': 'Play',
        'music.pause': 'Pause',
        'music.retry': 'Retry playback',
        'music.playlist': 'Playlist',
        'music.open': 'Open music player',
        'music.close': 'Close music player',
        'music.player': 'Music player panel',
        'music.loadingList': 'Loading playlist…',
        'music.emptyList': 'The playlist is empty. Add songs in data/music.json',
        'music.track': 'Track ',
        'music.noAudio': 'No audio available',
        'music.noAudioShort': '(no audio)',
        'music.buffering': 'Buffering…',
        'music.slowBuffering': 'Slow connection, buffering…',
        'music.autoplayBlocked': 'The browser blocked autoplay. Click play to start.',
        'music.networkOffline': 'Network disconnected. Playback will resume automatically.',
        'music.tryingBackup': 'Trying a backup audio source…',
        'music.reconnecting': 'Reconnecting…',
        'music.clickRetrySuffix': '. Click play to retry',
        'music.nextSoonSuffix': '. Trying the next track…',
        'music.playFailed': 'Playback failed. Check your connection and click play to retry.',
        'music.allFailed': 'Network error. None of the tracks can be played. Please try again later.',
        'music.fileUnplayable': 'The audio file cannot be played',
        'music.fileMissing': 'Audio file missing or format unsupported',
        'music.decodeFailed': 'Audio decoding failed',
        'music.retryCountPrefix': 'Network error. Retrying (',
        'music.retryCountSuffix': ')…',
        'music.multipleRetriesFailed': 'Network error. Playback still fails after several retries',
        'music.slowReconnectPrefix': 'Slow connection. Reconnecting (',
        'music.timeout': 'Network connection timed out',
        'music.resume': 'Resuming playback…',
        'music.loading': 'Loading…',
        'music.noSource': 'This track has no audio URL. Check data/music.json',
        'music.listLoading': 'The playlist is loading…',
        'music.listEmptyCannotPlay': 'The playlist is empty; nothing to play',
        'music.noPlayable': 'No playable audio in the playlist',
        'music.networkRestored': 'Network restored. Resuming playback…',

        // ---------- 登录 / 注册 ----------
        'auth.httpsRequired': 'Secure login is not available in this environment. Please use HTTPS.',
        'auth.checking': 'Checking login status',
        'auth.admin': 'Admin',
        'auth.account': 'Account: ',
        'auth.loginOrRegister': 'Log in or sign up',
        'auth.modalTitle': 'Log in / Sign up',
        'auth.modalSubtitle': 'Log in to join the discussion',
        'auth.close': 'Close',
        'auth.githubNote': 'First login creates an account automatically; only public profile data is stored.',
        'auth.orPassword': 'or use username & password',
        'auth.loginTab': 'Log in',
        'auth.registerTab': 'Sign up',
        'auth.username': 'Username',
        'auth.password': 'Password',
        'auth.usernamePlaceholder': 'Your username',
        'auth.passwordPlaceholder': 'Enter password',
        'auth.githubLogin': 'Continue with GitHub',
        'auth.githubAccountNote': 'If you signed up with GitHub, please use the GitHub button above.',
        'auth.displayName': 'Display name (optional)',
        'auth.email': 'Email (optional)',
        'auth.usernamePlaceholderReg': '3–20 characters; Chinese allowed',
        'auth.displayNamePlaceholder': 'Shown next to your comments',
        'auth.emailPlaceholder': 'For account recovery later',
        'auth.passwordPlaceholderReg': 'At least 8 characters',
        'auth.confirm': 'Confirm password',
        'auth.confirmPlaceholder': 'Type it again',
        'auth.registerSubmit': 'Sign up & log in',
        'auth.registerNote': 'Passwords are derived with PBKDF2 in your browser; the server only stores an irreversible digest.',
        'auth.myAccount': 'My account',
        'auth.accountSubtitle': 'Login status is synced with the comments',
        'auth.accountNote': "You're logged in. Head back to the article to comment.",
        'auth.logout': 'Log out',
        'auth.logoutBusy': 'Logging out…',
        'auth.footnote': 'By logging in, you agree that this site may store your public profile and session information.',
        'auth.loginMethods': 'Login method',
        'auth.role': 'Owner',
        'auth.submitBusy': 'Working…',
        'auth.submit': 'Submit',
        'auth.loginBusy': 'Logging in…',
        'auth.registerBusy': 'Signing up…',
        'auth.needFields': 'Please enter your username and password',
        'auth.loginFailed': 'Login failed. Please try again later.',
        'auth.registerFailed': 'Sign-up failed. Please try again later.',
        'auth.usernameInvalid': 'Username must be 3–20 characters: Chinese, letters, digits, underscore, or hyphen',
        'auth.passwordShort': 'Password must be at least 8 characters',
        'auth.passwordMismatch': "The two passwords don't match",
        'auth.registerTitle': 'Create account',
        'auth.loginTitle': 'Log in',
        'auth.registerSubtitle': 'Create an account to comment on articles',
        'auth.loginSubtitle': 'Log in to comment on articles',

        // ---------- 评论区 ----------
        'comments.heading': 'Comments',
        'comments.placeholder': 'Be kind. Share your thoughts…',
        'comments.ariaInput': 'Comment content',
        'comments.submit': 'Post comment',
        'comments.replySubmit': 'Post reply',
        'comments.reply': 'Reply',
        'comments.delete': 'Delete',
        'comments.cancel': 'Cancel',
        'comments.deleted': 'This comment has been deleted',
        'comments.admin': 'Owner',
        'comments.logout': 'Log out',
        'comments.checking': 'Checking login status…',
        'comments.loginTitle': 'Log in to comment',
        'comments.loginButton': 'Log in / Sign up',
        'comments.loginNote': 'Sign in with GitHub or a username and password. First login creates an account automatically.',
        'comments.emptyTitle': 'No comments yet',
        'comments.emptySubtitle': 'Log in and leave the first thought.',
        'comments.loading': 'Loading comments…',
        'comments.serviceUnavailable': 'The comment service is temporarily unavailable. Please try again later.',
        'comments.dbUnbound': 'The comment database is not bound yet. Configure COMMENT_DB as described in db/README.md.',
        'comments.dbNotInit': 'The comment database is not initialized yet. Run db/schema.d1.sql.',
        'comments.emptyError': 'Write something before posting',
        'comments.tooLong': 'Comments can be at most 2000 characters',
        'comments.posting': 'Posting…',
        'comments.postFailed': "Couldn't post your comment. Please try again later.",
        'comments.loginExpired': 'Your session has expired. Please log in again.',
        'comments.deleteConfirm': 'Delete this comment?',
        'comments.deleteFailed': 'Delete failed. Please try again later.',
        'comments.badResponse': 'Unexpected response data',
        'comments.loginComponentFailed': 'The login component failed to load. Please refresh the page.',
        'comments.oauth.unconfigured': 'GitHub login is not configured. Set GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET in Cloudflare first.',
        'comments.oauth.state_mismatch': 'The login session expired. Please click log in again.',
        'comments.oauth.access_denied': 'You cancelled GitHub authorization.',
        'comments.oauth.token_exchange_failed': 'GitHub login failed. Please try again later.',
        'comments.oauth.profile_failed': 'Could not read your GitHub profile. Please try again later.',
        'comments.oauth.username_conflict': 'This username is already linked to another GitHub account. Choose another username or contact the site owner.',
        'comments.oauth.oauth_failed': 'Login was not completed. Please try again later.',
        'comments.oauth.generic': 'Login was not completed. Please try again later.',
        'comments.justNow': 'just now',
        'comments.minutesAgo': ' min ago',
        'comments.hoursAgo': ' hr ago',
        'comments.daysAgo': ' days ago',

        // ---------- 阅读页 ----------
        'read.backHome': 'Back to home',
        'read.topTitle': "Omia-chan's Blog",
        'read.loadingTitle': 'Loading…',
        'read.loadingBody': 'Fetching the article',
        'read.notFoundTitle': 'Article not found',
        'read.notFoundBody': 'This article may have been deleted, or the link is incorrect.',
        'read.date': 'Date ',
        'read.author': 'Author Omia-chan',
        'read.length': 'Length ',
        'read.short': 'Short',
        'read.medium': 'Medium',
        'read.long': 'Long',
        'read.comments': 'Comments',
        'read.copy': 'Copy link',
        'read.copied': 'Copied',
        'read.copyFailed': 'Copy failed. Please copy the address bar link manually.',
        'read.footerNote': '© sunZshanY.inc · CC BY-NC-SA 4.0',
        'read.titleSuffix': " — Omia-chan's Blog",
        'read.404Title': "404 — Omia-chan's Blog",

        // ---------- 管理门禁 ----------
        'admin.title': 'Admin authentication',
        'admin.username': 'Username',
        'admin.password': 'Password',
        'admin.login': 'Log in',
        'admin.invalid': 'Invalid credentials',
        'admin.cryptoUnavailable': 'This environment does not support secure verification. Please use a modern browser over HTTPS.',

        // ---------- 开屏 / 404 ----------
        'splash.hint': 'Click anywhere to enter',
        'splash.welcome': 'Welcome to my website',
        'notfound.title': '404 - Page not found | Omia-chan\'s Blog',
        'notfound.message': 'This page is missing meow. It may be a network connection problem, or the site owner deleted the article meow.',
        'notfound.back': 'Back to home meow~'
    };

    function normalize(value) {
        return value === 'en' ? 'en' : 'zh';
    }

    function readLanguage() {
        try {
            return normalize(localStorage.getItem(STORAGE_KEY));
        } catch (error) {
            return normalize(root.getAttribute('data-lang'));
        }
    }

    function t(key, fallback) {
        if (current === 'en' && Object.prototype.hasOwnProperty.call(EN, key)) {
            return EN[key];
        }
        return fallback === undefined ? key : fallback;
    }

    function remember(el, kind, value) {
        var entry = saved.get(el);
        if (!entry) {
            entry = {};
            saved.set(el, entry);
        }
        if (!Object.prototype.hasOwnProperty.call(entry, kind)) entry[kind] = value;
        return entry[kind];
    }

    function translateOne(el) {
        var key;
        if ((key = el.getAttribute('data-i18n-html')) !== null) {
            var originalHtml = remember(el, 'html', el.innerHTML);
            el.innerHTML = current === 'en' ? t(key, originalHtml) : originalHtml;
            return;
        }
        if ((key = el.getAttribute('data-i18n')) !== null) {
            var originalText = remember(el, 'text', el.textContent);
            el.textContent = current === 'en' ? t(key, originalText) : originalText;
            return;
        }
        if ((key = el.getAttribute('data-i18n-placeholder')) !== null) {
            var originalPlaceholder = remember(el, 'placeholder', el.getAttribute('placeholder') || '');
            el.setAttribute('placeholder', current === 'en' ? t(key, originalPlaceholder) : originalPlaceholder);
        }
        if ((key = el.getAttribute('data-i18n-title')) !== null) {
            var originalTitle = remember(el, 'title', el.getAttribute('title') || '');
            el.setAttribute('title', current === 'en' ? t(key, originalTitle) : originalTitle);
        }
        if ((key = el.getAttribute('data-i18n-aria-label')) !== null) {
            var originalAria = remember(el, 'aria-label', el.getAttribute('aria-label') || '');
            el.setAttribute('aria-label', current === 'en' ? t(key, originalAria) : originalAria);
        }
    }

    function translateTree(scope) {
        var nodes = scope.querySelectorAll(
            '[data-i18n], [data-i18n-html], [data-i18n-placeholder], [data-i18n-title], [data-i18n-aria-label]'
        );
        nodes.forEach(translateOne);
        if (scope.matches && scope.matches(
            '[data-i18n], [data-i18n-html], [data-i18n-placeholder], [data-i18n-title], [data-i18n-aria-label]'
        )) {
            translateOne(scope);
        }
    }

    function updateToggles() {
        document.querySelectorAll('[data-lang-switch]').forEach(function (button) {
            var label = button.querySelector('[data-lang-label]');
            if (label) label.textContent = current === 'en' ? t('lang.zh', '中文') : t('lang.en', 'EN');
            var aria = current === 'en' ? t('lang.switchToChinese', '切换到中文') : t('lang.switchToEnglish', 'Switch to English');
            button.setAttribute('aria-label', aria);
            button.setAttribute('title', aria);
            button.setAttribute('aria-pressed', String(current === 'en'));
            button.setAttribute('data-lang', current);
        });
    }

    function apply() {
        root.setAttribute('lang', current === 'en' ? 'en' : 'zh-CN');
        root.setAttribute('data-lang', current);
        translateTree(document);
        updateToggles();
    }

    function notify() {
        var detail = { lang: current };
        document.dispatchEvent(new CustomEvent('omi:languagechange', { detail: detail }));
        listeners.slice().forEach(function (listener) {
            try { listener(current); } catch (error) {}
        });
    }

    function setLanguage(lang, persist) {
        var next = normalize(lang);
        if (persist) {
            try { localStorage.setItem(STORAGE_KEY, next); } catch (error) {}
        }
        if (next === current) {
            apply();
            updateToggles();
            return;
        }
        current = next;
        apply();
        notify();
    }

    function toggle() {
        setLanguage(current === 'en' ? 'zh' : 'en', true);
    }

    function bindToggles() {
        document.querySelectorAll('[data-lang-switch]').forEach(function (button) {
            if (button.dataset.langBound === '1') return;
            button.dataset.langBound = '1';
            button.addEventListener('click', function (event) {
                event.preventDefault();
                event.stopPropagation();
                toggle();
            });
        });
        updateToggles();
    }

    function onChange(listener) {
        if (typeof listener !== 'function') return function () {};
        listeners.push(listener);
        return function () {
            var index = listeners.indexOf(listener);
            if (index !== -1) listeners.splice(index, 1);
        };
    }

    current = readLanguage();
    apply();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            apply();
            bindToggles();
        }, { once: true });
    } else {
        apply();
        bindToggles();
    }

    window.addEventListener('storage', function (event) {
        try { if (event.storageArea !== localStorage) return; } catch (error) { return; }
        if (event.key === STORAGE_KEY || event.key === null) {
            current = readLanguage();
            apply();
            notify();
        }
    });

    window.addEventListener('pageshow', function (event) {
        if (event.persisted) {
            var previous = current;
            current = readLanguage();
            apply();
            updateToggles();
            if (current !== previous) notify();
        }
    });

    window.OmiI18n = Object.freeze({
        getLang: function () { return current; },
        isEnglish: function () { return current === 'en'; },
        setLang: setLanguage,
        toggle: toggle,
        t: t,
        apply: apply,
        onChange: onChange,
        storageKey: STORAGE_KEY
    });
})();
