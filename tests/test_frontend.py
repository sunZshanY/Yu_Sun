"""Browser regression checks. Run: python -m unittest discover -s tests -v"""
import functools
import json
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import unittest
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
POST = {"id": 1, "title": "Fresh article", "date": "2026-09-24",
        "content": "Updated article body.", "tags": ["test"]}
USER = {"id": 7, "username": "alice", "displayName": "Alice",
        "avatarUrl": "", "role": "user"}
COMMENT = {
    "id": 101, "post_id": 1, "parent_id": None, "content": "Nice article!",
    "status": "visible", "created_at": "2026-01-01T00:00:00.000Z",
    "updated_at": "2026-01-01T00:00:00.000Z", "user": USER, "replies": []
}


class StaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class BrowserTests(unittest.TestCase):
    site_root = ROOT

    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(
            ("127.0.0.1", 0), functools.partial(StaticHandler, directory=str(cls.site_root)))
        cls.server_thread = Thread(target=cls.server.serve_forever, daemon=True)
        cls.server_thread.start()
        cls.origin = "http://127.0.0.1:" + str(cls.server.server_port)
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        cls.server.shutdown()
        cls.server.server_close()
        cls.server_thread.join()

    def setUp(self):
        self.context = self.browser.new_context(viewport={"width": 1440, "height": 900})
        # Keep regression runs local: do not contact analytics or third-party widgets.
        self.context.route("**/*", lambda route: route.continue_()
                           if route.request.url.startswith(self.origin + "/") else route.abort())
        self.context.route("**/api/bg?*", lambda route: route.abort())
        self.context.route("**/api/visitors/heartbeat", lambda route: route.fulfill(status=204))
        self.context.route("**/api/posts-data", lambda route: route.fulfill(status=503))
        self.errors = []
        self.context.on("page", lambda page: page.on("pageerror", lambda error: self.errors.append(str(error))))
        self.page = self.context.new_page()

    def tearDown(self):
        self.context.unroute_all(behavior="wait")
        self.context.close()
        self.assertEqual(self.errors, [], "Unexpected browser JavaScript errors")

    def goto(self, path="home.html"):
        self.page.goto(self.origin + "/" + path, wait_until="domcontentloaded")


@unittest.skipUnless((ROOT / "dist/index.html").exists(), "Build Koharu first")
class KoharuTests(BrowserTests):
    site_root = ROOT / "dist"

    def test_wallpaper_on_load_click_and_timer(self):
        requests = []

        def wallpaper(route):
            requests.append(route.request.url)
            file = "hello.webp" if len(requests) % 2 else "desk.webp"
            route.fulfill(path=ROOT / "images/covers" / file)

        self.context.route("**/api/bg?*", wallpaper)
        self.page.clock.install()
        self.goto("")
        button = self.page.get_by_role("button", name="刷新雫 API 壁纸")
        image = self.page.locator('#banner-box > img[src^="/api/bg?"]')
        expect(image).to_have_js_property("naturalWidth", 800)
        button.click()
        expect(image).to_have_js_property("naturalWidth", 850)
        self.page.clock.fast_forward(61000)
        expect(image).to_have_js_property("naturalWidth", 800)
        self.assertEqual(len(requests), 3)
        self.assertEqual(len(set(requests)), 3)

    def test_mobile_wallpaper_fallback_and_reduced_motion(self):
        self.page.set_viewport_size({"width": 375, "height": 810})
        self.page.emulate_media(reduced_motion="reduce")
        self.page.clock.install()
        self.goto("en/")
        button = self.page.get_by_role("button", name="Refresh Shizuku wallpaper")
        expect(button).to_have_attribute("title", "Local wallpaper · Retry Shizuku API")
        expect(self.page.locator("#banner-box picture img")).to_be_visible()
        button.click()
        image = self.page.locator("#banner-box > img")
        expect(image).to_have_attribute("src", "/images/covers/hello.webp")
        self.context.route("**/api/bg?*", lambda route: route.fulfill(path=ROOT / "images/covers/desk.webp"))
        self.page.clock.fast_forward(61000)
        expect(image).to_have_attribute("src", "/images/covers/hello.webp")
        button.click()
        expect(image).to_have_js_property("naturalWidth", 850)


class FrontendTests(BrowserTests):
    def theme(self, page, mode):
        expect(page.locator("html")).to_have_attribute("data-theme", mode)
        expect(page.locator('[data-theme-value="' + mode + '"]')).to_have_attribute("aria-pressed", "true")
        self.assertEqual(page.locator('[data-theme-value][aria-pressed="true"]').count(), 1)

    def api(self, payload):
        self.context.route("**/api/posts-data", lambda route: route.fulfill(json=payload))

    def mock_api(self, pattern, payload, status=200):
        self.context.unroute(pattern)
        self.context.route(pattern, lambda route: route.fulfill(
            status=status, content_type="application/json", body=json.dumps(payload)))

    def test_comments_live_under_article_and_require_login(self):
        self.mock_api("**/api/auth/me", {"user": None})
        self.mock_api("**/api/comments**", {"comments": [COMMENT], "total": 1})

        self.goto("read.html?post=1")
        expect(self.page.locator("#comments")).to_be_visible()
        expect(self.page.locator(".article-title")).to_have_text("Hello World")
        expect(self.page.locator(".comment-content").first).to_have_text("Nice article!")
        expect(self.page.locator("#commentsCount")).to_have_text("1")
        expect(self.page.locator("#commentCompose")).to_be_hidden()
        expect(self.page.locator("#commentsEmpty")).to_be_hidden()

        login = self.page.locator(".comment-login-btn")
        expect(login).to_be_visible()
        expect(login).to_have_text("使用 GitHub 登录")
        self.context.route("**/api/auth/github/start?*", lambda route: route.fulfill(status=204))
        with self.page.expect_request("**/api/auth/github/start?*") as start:
            login.click()
        self.assertEqual(parse_qs(urlsplit(start.value.url).query)["return"],
                         ["/read.html?post=1#comments"])

    def test_home_has_no_discussion_panel(self):
        self.goto("home.html")
        expect(self.page.locator('[data-panel="discussion"]')).to_have_count(0)
        expect(self.page.locator("#discussion")).to_have_count(0)
        expect(self.page.locator('script[src*="giscus"]')).to_have_count(0)

    def test_no_header_login_or_password_modal(self):
        self.mock_api("**/api/auth/me", {"user": None})
        self.mock_api("**/api/comments**", {"comments": [], "total": 0})
        for path in ["home.html", "read.html?post=1"]:
            with self.subTest(path=path):
                self.goto(path)
                expect(self.page.locator("[data-auth-slot], .auth-pill, #authModal, #authLoginForm, #authRegisterForm")).to_have_count(0)
                if path == "home.html":
                    expect(self.page.locator(".comment-login-btn")).to_have_count(0)

    def test_cancelled_github_login_can_retry(self):
        self.mock_api("**/api/auth/me", {"user": None})
        self.mock_api("**/api/comments**", {"comments": [], "total": 0})
        self.goto("read.html?post=1&comment_auth=access_denied#comments")
        expect(self.page.locator(".comments-auth-error")).to_contain_text("取消")
        expect(self.page.locator(".comment-login-btn")).to_be_visible()
        expect(self.page).to_have_url(self.origin + "/read.html?post=1#comments")

    def test_logged_in_user_can_post_comment(self):
        created = dict(COMMENT, id=102, content="Hello from the test")
        posted = []

        def comments_handler(route):
            if route.request.method == "POST":
                posted.append(json.loads(route.request.post_data))
                route.fulfill(json={"ok": True, "comment": created})
            else:
                route.fulfill(json={"comments": [], "total": 0})

        self.mock_api("**/api/auth/me", {"user": USER})
        self.context.unroute("**/api/comments**")
        self.context.route("**/api/comments**", comments_handler)

        self.goto("read.html?post=1")
        expect(self.page.locator("#commentCompose")).to_be_visible()
        expect(self.page.locator("#commentsEmpty")).to_be_visible()

        self.page.locator("#commentInput").fill("Hello from the test")
        self.page.locator("#commentSubmit").click()
        expect(self.page.locator(".comment-content").first).to_have_text("Hello from the test")
        expect(self.page.locator("#commentsCount")).to_have_text("1")
        expect(self.page.locator("#commentsEmpty")).to_be_hidden()
        self.assertEqual(posted, [{
            "postId": 1,
            "content": "Hello from the test",
            "parentId": None
        }])

        self.mock_api("**/api/auth/logout", {"ok": True})
        self.page.locator("#commentsAccount button").click()
        expect(self.page.locator("#commentCompose")).to_be_hidden()
        expect(self.page.locator(".comment-login-btn")).to_be_visible()
        expect(self.page.locator(".comment-actions button")).to_have_count(0)
        expect(self.page.locator(".comment-content").first).to_have_text("Hello from the test")

    def test_comments_offline_shows_status(self):
        self.goto("read.html?post=1")
        expect(self.page.locator("#comments")).to_be_visible()
        expect(self.page.locator("#commentsStatus")).to_contain_text("评论服务暂不可用")
        expect(self.page.locator("#commentCompose")).to_be_hidden()
        expect(self.page.locator(".comment-login-btn")).to_be_visible()

    def test_sliding_thumb_and_keyboard_on_both_pages(self):
        for path in ["home.html", "read.html?post=1"]:
            with self.subTest(path=path):
                self.goto(path)
                self.theme(self.page, "light")
                self.assertIn(self.page.locator(".theme-switch").evaluate(
                    "el => getComputedStyle(el).display"), ["flex", "inline-flex"])
                motion = self.page.evaluate("""() => {
                    const control = document.querySelector('.theme-switch');
                    const style = () => getComputedStyle(control, '::before');
                    const x = () => new DOMMatrixReadOnly(style().transform).m41;
                    const start = x();
                    document.querySelector('[data-theme-value="dark"]').click();
                    style().transform;
                    const animation = control.getAnimations({subtree: true})
                        .find(item => item.transitionProperty === 'transform');
                    if (!animation) throw new Error('Missing sliding transition');
                    animation.pause();
                    animation.currentTime = animation.effect.getTiming().duration / 2;
                    const middle = x();
                    animation.finish();
                    return {start, middle, end: x(), width: parseFloat(style().width)};
                }""")
                self.assertEqual(motion["start"], 0)
                self.assertGreater(motion["middle"], 0)
                self.assertLess(motion["middle"], motion["end"])
                self.assertAlmostEqual(motion["end"], motion["width"], delta=1)
                self.theme(self.page, "dark")
                dark = self.page.get_by_role("button", name="深色主题", exact=True)
                dark.focus()
                dark.press("ArrowLeft")
                self.theme(self.page, "light")
                self.page.keyboard.press("ArrowRight")
                self.theme(self.page, "dark")
                light = self.page.get_by_role("button", name="浅色主题", exact=True)
                light.focus()
                light.press("Space")
                self.theme(self.page, "light")

    def test_restore_before_body_and_sync_across_tabs(self):
        self.context.add_init_script("""try { localStorage.setItem('omiblog_theme', 'dark'); } catch (error) {}
            new MutationObserver(records => {
                if (!window.themeBoot && records.some(record => record.attributeName === 'data-theme')) {
                    window.themeBoot = {theme: document.documentElement.dataset.theme, bodyExists: !!document.body};
                }
            }).observe(document, {subtree: true, attributes: true});""")
        self.goto()
        self.theme(self.page, "dark")
        self.assertEqual(self.page.evaluate("window.themeBoot"), {"theme": "dark", "bodyExists": False})
        reader = self.context.new_page()
        reader.goto(self.origin + "/read.html?post=1")
        self.theme(reader, "dark")
        reader.get_by_role("button", name="浅色主题", exact=True).click()
        self.theme(self.page, "light")
        reader.get_by_role("button", name="深色主题", exact=True).click()
        self.theme(self.page, "dark")
        reader.evaluate("localStorage.clear()")
        self.theme(self.page, "light")

    def test_saved_choice_survives_navigation_reload_and_invalid_value(self):
        self.goto()
        self.page.get_by_role("button", name="深色主题", exact=True).click()
        self.page.reload()
        self.theme(self.page, "dark")
        self.goto("read.html?post=1")
        self.theme(self.page, "dark")
        self.page.evaluate("localStorage.setItem('omiblog_theme', 'invalid')")
        self.page.reload()
        self.theme(self.page, "light")

    def test_mobile_layout_and_reduced_motion(self):
        self.page.emulate_media(reduced_motion="reduce")
        for width in [320, 375, 480, 768, 1440]:
            self.page.set_viewport_size({"width": width, "height": 850})
            for path in ["home.html", "read.html?post=1"]:
                with self.subTest(width=width, path=path):
                    self.goto(path)
                    self.page.get_by_role("button", name="深色主题", exact=True).click()
                    self.theme(self.page, "dark")
                    layout = self.page.locator(".theme-switch").evaluate("""el => {
                        const box = el.getBoundingClientRect();
                        const topbar = el.closest('header').getBoundingClientRect();
                        return {left: box.left, right: box.right, top: box.top, bottom: box.bottom,
                            barBottom: topbar.bottom, viewport: innerWidth,
                            duration: getComputedStyle(el, '::before').transitionDuration,
                            overflow: document.documentElement.scrollWidth > innerWidth};
                    }""")
                    self.assertGreaterEqual(layout["left"], 0)
                    self.assertLessEqual(layout["right"], layout["viewport"])
                    self.assertGreaterEqual(layout["top"], 0)
                    self.assertLessEqual(layout["bottom"], layout["barBottom"])
                    self.assertFalse(layout["overflow"])
                    self.assertTrue(all(float(value.strip().removesuffix("s")) == 0
                                        for value in layout["duration"].split(",")))

    def test_blocked_storage_does_not_break_theme_or_content(self):
        self.context.add_init_script("""for (const key of ['localStorage', 'sessionStorage']) {
            Object.defineProperty(window, key, {get() { throw new DOMException('Blocked', 'SecurityError'); }});
        }""")
        for path, selector in [("home.html", ".blog-card"), ("read.html?post=1", ".article-title")]:
            self.goto(path)
            expect(self.page.locator(selector).first).to_be_visible()
            self.page.get_by_role("button", name="深色主题", exact=True).click()
            self.theme(self.page, "dark")

    def test_live_posts_replace_stale_cache_and_preserve_home_interactions(self):
        self.api({"posts": [POST]})
        stale = dict(POST, title="Stale article")
        self.context.add_init_script("localStorage.setItem('omiblog_z', " + json.dumps(json.dumps([stale])) + ");")
        self.goto("read.html?post=1")
        expect(self.page.locator(".article-title")).to_have_text("Fresh article")
        self.goto()
        expect(self.page.locator(".blog-card-title")).to_have_text("Fresh article")
        self.page.locator("#blogSearch").fill("missing")
        expect(self.page.locator("#blogEmpty")).to_be_visible()
        self.page.locator("#blogSearch").fill("Fresh")
        expect(self.page.locator(".blog-card")).to_be_visible()
        self.page.locator(".read-more").click()
        expect(self.page.locator(".blog-card")).to_have_class("blog-card expanded")
        self.page.locator(".blog-card-title").click()
        expect(self.page.locator(".article-title")).to_have_text("Fresh article")

    def test_invalid_api_uses_static_data_and_offline_uses_cache(self):
        self.api({"unexpected": []})
        self.goto("read.html?post=1")
        expect(self.page.locator(".article-title")).to_have_text("Hello World")
        self.page.evaluate("post => localStorage.setItem('omiblog_z', JSON.stringify([post]))", POST)
        self.context.route("**/data/posts.json", lambda route: route.fulfill(status=503))
        self.page.reload()
        expect(self.page.locator(".article-title")).to_have_text("Fresh article")
        self.page.evaluate("localStorage.setItem('omiblog_z', '{broken')")
        self.page.reload()
        expect(self.page.locator(".read-404 h2")).to_contain_text("文章未找到")

    def test_hanging_api_times_out_to_static_data(self):
        pending_routes = []
        self.context.route("**/api/posts-data", lambda route: pending_routes.append(route))
        self.page.clock.install()
        self.goto("read.html?post=1")
        try:
            expect(self.page.locator(".read-404 h2")).to_contain_text("加载中")
            self.page.clock.fast_forward(8100)
            expect(self.page.locator(".article-title")).to_have_text("Hello World")
        finally:
            for route in pending_routes:
                route.abort()


    def test_language_button_translates_site_and_persists(self):
        self.goto("home.html")
        toggle = self.page.locator("[data-lang-switch]")
        expect(toggle).to_be_visible()
        expect(toggle).to_have_text("EN")

        toggle.click()
        expect(self.page.locator("html")).to_have_attribute("lang", "en")
        expect(self.page.locator('[data-panel="blog"]')).to_have_text("Blog")
        expect(self.page.locator("#blogHeading")).to_contain_text("A few notes")
        expect(self.page.locator('[data-blog-id="2"] .blog-card-title')).to_have_text(
            "The Earth chart is pretty satisfying")
        expect(self.page.locator(".hero-title")).to_have_text("Welcome to my website")
        expect(self.page.locator(".hero-subtitle")).to_have_text("My name is Yu Sun")
        expect(self.page.locator('[data-i18n-html="intro.attribute"]')).to_have_text(
            "Attribute: Pure slut & Turing")
        expect(self.page.locator('[data-i18n-html="intro.maimaiRating"]')).to_have_text(
            "maimai DX rating: 13417 awmc")
        wallpaper = self.page.locator("#wallpaperInfo")
        expect(wallpaper).to_contain_text("Local wallpaper |")
        self.assertNotIn("本地壁纸", wallpaper.text_content())
        self.assertNotRegex(wallpaper.text_content(), r"[\u4e00-\u9fff]")
        expect(toggle).to_have_text("中文")

        self.page.reload()
        expect(self.page.locator('[data-panel="blog"]')).to_have_text("Blog")
        self.goto("read.html?post=9")
        expect(self.page.locator(".article-title")).to_have_text("Another year has passed")
        expect(self.page.locator(".article-meta")).to_contain_text("Length Long")

        self.page.locator("[data-lang-switch]").click()
        expect(self.page.locator(".article-title")).to_have_text("又是一年过去了")
        expect(self.page.locator("html")).to_have_attribute("lang", "zh-CN")

    def test_latest_first_and_collapsed_filter_preserves_selection(self):
        self.api({"posts": [POST, dict(POST, id=2, date="2026-10-02",
                                        title="Next post", tags=["music"])]})
        self.goto()
        expect(self.page.locator(".blog-card-title").first).to_have_text("Next post")
        toggle = self.page.locator(".filter-toggle")
        toggle.click()
        self.page.locator('[data-tag="test"]').click()
        toggle.click()
        expect(self.page.locator("#blogTagFilter")).to_be_hidden()
        expect(self.page.locator(".blog-card-title")).to_have_text("Fresh article")
        self.page.locator("#blogSearch").fill("Next")
        expect(self.page.locator("#blogEmpty")).to_be_visible()
        toggle.click()
        self.page.locator('[data-tag=""]').click()
        expect(self.page.locator(".blog-card-title")).to_have_text("Next post")

    def test_typing_delete_and_replay(self):
        self.page.clock.install()
        self.goto("index.html")
        def length():
            return self.page.locator("h1").evaluate("""el => {
                const copy = el.cloneNode(true);
                copy.querySelectorAll('.type-rest, svg').forEach(n => n.remove());
                return copy.textContent.trim().length;
            }""")
        self.page.clock.run_for(600)
        partial = length()
        self.page.clock.run_for(1350)
        full = length()
        self.assertGreater(partial, 0)
        self.assertGreater(full, partial)
        self.page.clock.run_for(1050)
        self.assertLess(length(), full)
        self.page.clock.run_for(900)
        expect(self.page.locator(".rinui-topbar")).to_be_visible()
        samples = []
        for _ in range(28):
            self.page.clock.run_for(250)
            samples.append(length())
        full = len("Hi, 我是Yu Sun")
        self.assertIn(full, samples)
        after_first = samples[samples.index(full) + 1:]
        self.assertLess(min(after_first), full // 2)
        self.assertIn(full, after_first[after_first.index(min(after_first)) + 1:])

    def test_api_wallpaper_updates_on_load_click_and_timer(self):
        requests = []
        def wallpaper(route):
            requests.append(route.request.url)
            route.fulfill(path=ROOT / "images/covers/summer.webp")
        self.context.route("**/api/bg?*", wallpaper)
        self.page.clock.install()
        self.goto()
        expect(self.page.locator("#apiStatusDot")).to_have_class("status-dot connected")
        self.assertEqual(len(requests), 1)
        self.page.locator("#nextArt").click()
        expect(self.page.locator("#nextArt")).to_be_enabled()
        self.assertEqual(len(requests), 2)
        self.page.locator("#prevArt").click()
        expect(self.page.locator("#bgLayer img")).to_have_attribute("src", requests[0].removeprefix(self.origin))
        self.page.clock.fast_forward(61000)
        expect(self.page.locator("#nextArt")).to_be_enabled()
        self.assertEqual(len(requests), 3)

    def test_splash_screen_shows_greeting_and_enters_home(self):
        self.goto("index.html")
        expect(self.page.locator(".title")).to_have_text("Hello My name is Yu Sun")
        expect(self.page.locator(".welcome")).to_have_text("欢迎来到我的博客网站")
        self.page.mouse.click(5, 5)
        expect(self.page.locator(".rinui-topbar")).to_be_visible()
        expect(self.page.locator(".hero-title")).to_have_text("欢迎来到我的网页")
        expect(self.page.locator(".hero-subtitle")).to_have_text("我是Yu Sun")


if __name__ == "__main__":
    unittest.main(verbosity=2)
