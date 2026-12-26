// Keep the original line breaks, font weights and accessible heading throughout.
(function () {
    'use strict';
    const target = document.querySelector('[data-typewriter]');
    if (!target) return;
    const intro = target.dataset.typewriter === 'intro';
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let timer;
    let runs = [];

    function complete() {
        document.dispatchEvent(new Event('intro:complete'));
    }

    function start() {
        clearTimeout(timer);
        for (const run of runs) {
            run.shown.replaceWith(run.text);
            run.rest.remove();
        }
        runs = [];
        const heading = target.closest('h1');
        heading.setAttribute('aria-label', target.innerText.replace(/\s+/g, ' ').trim());
        if (motion.matches) {
            if (intro) timer = setTimeout(complete, 1700);
            return;
        }

        const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) {
            if (walker.currentNode.parentElement.getClientRects().length) nodes.push(walker.currentNode);
        }
        let length = 0;
        for (const node of nodes) {
            const text = node.data;
            const chars = Array.from(text);
            const shown = document.createElement('span');
            const rest = document.createElement('span');
            rest.className = 'type-rest';
            rest.textContent = text;
            node.replaceWith(shown, rest);
            runs.push({ shown, rest, text, chars, offset: length });
            length += chars.length;
        }

        if (!length) {
            if (intro) timer = setTimeout(complete, 1700);
            return;
        }
        let count = 0;
        let deleting = false;
        function tick() {
            for (const run of runs) {
                const n = Math.max(0, count - run.offset);
                run.shown.textContent = run.chars.slice(0, n).join('');
                run.rest.textContent = run.chars.slice(n).join('');
                run.shown.classList.toggle('type-caret',
                    (n > 0 && n <= run.chars.length) || (count === 0 && run.offset === 0));
            }
            if (count === 0 && deleting && intro) {
                timer = setTimeout(complete, 140);
                return;
            }
            let delay = deleting ? (intro ? 32 : 58) : (intro ? 72 : 118);
            if (count === length) {
                deleting = true;
                delay = intro ? 1050 : 2550;
            } else if (count === 0) {
                deleting = false;
                delay = intro ? 90 : 210;
            }
            count += deleting ? -1 : 1;
            timer = setTimeout(tick, delay);
        }
        tick();
    }

    // Wait for the initial translation to finish before wrapping the text nodes.
    document.addEventListener('DOMContentLoaded', start, { once: true });
    if (!intro) document.addEventListener('omi:languagechange', start);
    motion.addEventListener('change', start);
})();
