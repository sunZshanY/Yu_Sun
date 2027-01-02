// Yu Sun adaptation of astro-koharu 7.9.1, 2026-12-27, AGPL-3.0.
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const root = process.cwd();
const read = path => readFileSync(path, 'utf8');
const write = (path, body) => writeFileSync(path, body);
const fromSite = path => read(resolve(root, path));
const siteData = name => JSON.parse(fromSite('data/' + name + '.json'));
const theme = process.argv[2];
if (!theme || resolve(theme) === root) throw Error('Pass a disposable astro-koharu checkout');
process.chdir(theme);
const require = createRequire(resolve('package.json'));
const yaml = require('yaml');
const sharp = require('sharp');
if (require('./package.json').name !== 'astro-koharu') throw Error('Unexpected theme');
function patch(path, before, after) {
  const source = read(path);
  if (!source.includes(before)) throw Error('Theme changed: ' + path);
  write(path, source.replace(before, () => after));
}
const config = yaml.parse(read('config/site.yaml'));
// The pinned theme ships Twitter as a commented example. Leave the URL to the site settings below.
config.social.twitter ??= { icon: 'ri:twitter-x-fill' };

// Mount the theme's localized Friends pages under the site's custom route.
write('src/pages/friend-line.astro', read('src/pages/friends.astro'));
write('src/pages/[lang]/friend-line.astro', read('src/pages/[lang]/friends.astro').replace('../friends.astro', '../friend-line.astro'));
write('src/components/friends/FriendsContent.astro', fromSite('koharu/FriendsContent.astro'));
// Remix Icon has no "ri:friends" glyph. Resolve the alias for both navigation menus.
patch('src/constants/site-config.ts', 'yamlConfig.navigation ?? DEFAULT_ROUTERS',
  `(yamlConfig.navigation ?? DEFAULT_ROUTERS).map(item => item.icon === 'ri:friends'
    ? { ...item, icon: 'ri:links-line', nameKey: 'nav.friends' as const } : item)`);

const github = 'https://github.com/sunZshanY';
const source = github + '/Yu_Sun';
Object.assign(config.site, {
  title: 'Yu Sun 的博客网', alternate: 'Yu Sun', name: 'Yu Sun', author: 'Yu Sun',
  subtitle: '写代码，打舞萌，记录日常。', description: '编程 · 舞萌 DX · ACGN',
  url: 'https://omiasun.pages.dev', startYear: 2026, keywords: ['Yu Sun','Omia','舞萌','编程'],
  showLogo: true, avatar: '/images/maomao.jpg', defaultOgImage: '/images/covers/summer.webp'
});
config.i18n.locales = config.i18n.locales.slice(0,2);
config.social.github.url = "https://github.com/sunZshanY";
config.social.email.url = 'mailto:15157706990shanyu@gmail.com';
config.social.twitter.url="https://x.com/MikotoSun128376";
const nav = (name, path, icon, nameKey) => ({name,path,icon,nameKey});
Object.assign(config,{
  featuredSeries: [], featuredCategories: [], announcements: [],
  categoryMap: {日常:'life',编程:'code',舞萌:'maimai'},
  navigation: [
    nav('首页','/','ri:home-heart-fill','nav.home'),
    config.navigation.find(n=>n.nameKey==='nav.posts'),
    nav('项目','/projects','ri:code-box-line'),
    nav('友链','/friend-line','ri:friends'),
    nav('歌单','/music','ri:music-2-line'),
    nav('关于我','/about','ri:user-heart-line','nav.about')
  ],
  articleLicense: {enabled:true,name:'CC BY-NC-SA 4.0',url:'https://creativecommons.org/licenses/by-nc-sa/4.0/'},
  bgm: {enabled:false,audio:[]}, friends:{groups:[],data:[]}, editor:{enabled:false},
  colophon:{enabled:false}, bangumi:null, postActions:{copyMarkdown:true,downloadMarkdown:true,openInEditor:'off'}
});
write('config/site.yaml',yaml.stringify(config));
write('config/i18n-content.yaml',yaml.stringify({en:{categories:{life:'Life',code:'Programming',maimai:'maimai'}}}));
for (const lang of ['', '[lang]/']) {
  for (const page of ['bangumi','friends']) rmSync('src/pages/'+lang+page+'.astro');
}
for (const dir of ['images','data','css','js','music','_p','explanation','read.html'])
  cpSync(resolve(root,dir),'public/'+dir,{recursive:true});
write('public/classic.html',fromSite('home.html'));
write('public/splash.html',fromSite('index.html'));
write('public/_redirects','/home / 302\n');
cpSync(resolve(root,'koharu/LICENSE'),'public/koharu-license.txt');
for (const width of [800,1200,1600,1920])
  await sharp('public/images/covers/summer.webp').resize(width).webp({quality:88}).toFile('public/img/site_header_'+width+'.webp');
patch('src/layouts/HeadMeta.astro','type="image/svg+xml" href="/favicon.ico"','type="image/jpeg" href="/images/maomao.jpg"');
patch('src/components/layout/Footer.astro','<!-- Site Stats -->',
  '<div class="text-sm text-muted-foreground"><a href="'+source+'">本站源码</a> · <a href="/koharu-license.txt">AGPL-3.0</a> · <a href="/classic" data-astro-reload>经典版</a></div>');

// Keep stable numeric slugs across languages and the existing D1 comment threads.
rmSync('src/content/blog',{recursive:true});
mkdirSync('src/content/blog/en',{recursive:true});
const covers = ['','hello.webp','earth.webp','linux.svg','paper.svg','school.svg','rating.webp','messages.svg','code.svg','desk.webp'];
const translations = siteData('posts-en').posts;
const escape = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
for (const post of siteData('posts').posts) {
  const {id,date,images} = post;
  if (!Number.isSafeInteger(Number(id))) throw Error('Invalid article id');
  for (const prefix of ['', 'en/']) {
    const entry = prefix ? translations[id] : post;
    if (!entry) continue;
    const front = {title:entry.title,date,link:String(id),tags:entry.tags,
      cover:'/images/covers/'+(covers[id] || 'paper.svg'),
      categories:[[2,6].includes(id)?'舞萌':[3,8].includes(id)?'编程':'日常']};
    const paragraphs = entry.content.trim().split(/\n\s*\n/).map(p=>'<p>'+escape(p.trim()).replaceAll('\n','<br />')+'</p>');
    for (const img of [images].flat().filter(Boolean)) {
      if (/^(images\/|https:\/\/)/.test(img)) paragraphs.push('![](<'+encodeURI(img.startsWith('images/')?'/'+img:img)+'>)');
    }
    write('src/content/blog/'+prefix+id+'.md','---\n'+yaml.stringify(front)+'---\n\n'+paragraphs.join('\n\n')+'\n');
  }
}
function page(name,title,body) {
  write('src/pages/'+name+'.md','---\nlayout: ../layouts/PageLayout.astro\ntitle: '+title+'\ncoverTitle: '+title+'\n---\n\n'+body+'\n');
}
page('about','关于我','Hello大家好，我是 **Yu Sun**，一名写代码的中职生。喜欢玩舞萌 DX、看乐队番和 ACGN文化。\n\n[GitHub]('+github+') · [更多个人资料](/classic)');
const projects = [
  ['todo-cli','用 C 编写的命令行待办事项工具。'],
  ['chargebuddy-help','手机电量不足时，自动寻找附近的充电宝。'],
  ['nanox','结合 nano 和 Vim 的编辑方式，支持编译、调试和运行 C 与 C++ 程序。'],
  ['news-review','用 Python 和 QML 为 Class Widgets 2 开发的桌面新闻插件。']
];
page('projects','项目',projects.map(([name,desc])=>'## ['+name+']('+github+'/'+name+')\n\n'+desc).join('\n\n'));
write('src/pages/[lang]/projects.astro',read('src/pages/[lang]/about.astro').replace('about.md','projects.md'));
page('music','歌单',siteData('music').playlist.map(t=>'## '+t.title+'\n\n'+t.artist+'\n\n<audio controls preload="none" src="/'+encodeURI(t.url)+'"></audio>').join('\n\n'));

// Reuse the site's GitHub comment component under the Astro router.
const discussion = fromSite('read.html').match(/<section class="read-comments"[\s\S]*?<\/section>/)[0];
patch('src/pages/post/[...slug].astro','<Comment />',
  discussion.replace('<section ', '<section data-post-id={postSlug} '));
const tokens = fromSite('css/theme.css').split('.theme-switch {')[0].replaceAll('[data-theme="dark"]','.dark');
write('public/css/account.css',tokens+'\n'+fromSite('css/comments.css')+
  '\n.read-comments {width:100%}');
patch('src/layouts/Layout.astro','<ClientRouter />',`<ClientRouter />
    <link rel="stylesheet" href="/css/account.css" />
    <script is:inline>
      if (new URLSearchParams(location.search).has('admin')) location.replace('/classic'+location.search);
    </script>
    <script is:inline defer src="/js/i18n.js"></script>
    <script is:inline defer src="/js/comments.js"></script>`);
patch('public/js/i18n.js','current = readLanguage();',`current = location.pathname.startsWith('/en/') ? 'en' : 'zh';
    document.addEventListener('astro:page-load', function () {
        setLanguage(location.pathname.startsWith('/en/') ? 'en' : 'zh', false);
    });`);

const cover = 'src/components/ui/cover/Cover.astro';
// The home page and its pagination share the untitled cover in both locales.
write('src/components/ui/cover/ShizukuWallpaper.astro', fromSite('koharu/ShizukuWallpaper.astro'));
patch(cover, "import WaveSvg from './wave';", `import WaveSvg from './wave';
import ShizukuWallpaper from './ShizukuWallpaper.astro';`);
patch(cover, '<WaveSvg />', `<WaveSvg />
  {!title && !data && <ShizukuWallpaper locale={locale} />}`);
patch(cover,'text-5xl/[1.2]">{siteConfig?.alternate}', 'text-lg tracking-widest">{locale === "en" ? "Welcome to my website" : "欢迎来到我的网页"}');
patch(cover,'{siteConfig?.title}', '{locale === "en" ? "Hi, I’m Yu Sun" : "Hi, 我是 Yu Sun"}');
patch(cover,'{siteConfig?.subtitle}', '{locale === "en" ? "Code, maimai, and everyday life." : siteConfig?.subtitle}');
patch(cover,'mt-3 text-5xl/[1.2] font-bold tracking-widest','mt-3 text-5xl/[1.2] font-bold tracking-wide text-center tablet:text-3xl');

// Use the supplied transparent mark at 44px high, or 36px beside the mobile menu.
const header = 'src/components/layout/Header.astro';
patch(header, "import logoSrc from '@assets/svg/logo.svg?url';", "const logoSrc = '/images/yu-sun-logo.webp';");
patch(header, 'tablet:grid-cols-[minmax(3rem,1fr)_auto_1fr]', 'tablet:grid-cols-[3rem_auto_1fr]');
patch(header, 'class="h-8 w-auto" width="448" height="153"', 'class="h-11 w-auto" width="292" height="192"');
patch(header, 'class="h-8 w-auto" width="448" height="153"', 'class="h-9 w-auto" width="292" height="192"');
patch('src/components/layout/MobilePostHeader/index.tsx',
  'className="h-8 w-auto" width={448} height={153}', 'className="h-9 w-auto" width={292} height={192}');
