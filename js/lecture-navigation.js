/**
 * The recording, Web Audio graph and phone controls stay in their original
 * document. Only a listener with an open player needs the site viewport.
 */
export function installLectureNavigation({ player, navigateLibrary }) {
    const header = document.querySelector('.lecture-home').closest('header');
    const library = document.getElementById('listening-library');
    const canonical = document.querySelector('link[rel="canonical"]');
    const libraryCanonical = canonical?.href;
    const loadError = 'That page couldn’t open. Check your connection and try again.';
    let page, libraryURL = location.href;

    function ordinaryLink(event) {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        const link = event.target.closest('a[href]');
        if (!link || link.target || link.hasAttribute('download') || link.origin !== location.origin) return;
        return link;
    }

    function showLibrary(focus) {
        // Retain the browsing context for Back/Forward across the library.
        // Removing it would leave invisible history steps for earlier pages.
        if (page) page.hidden = true;
        header.hidden = library.hidden = false;
        document.body.classList.remove('browsing-site');
        if (canonical) canonical.href = libraryCanonical;
        navigateLibrary(focus);
    }

    // In-page navigation in the viewport already creates a browser history
    // entry. Mirror the visible address without adding a second Back step.
    function syncPage() {
        const doc = page.contentDocument;
        if (page.hidden || !doc || doc.URL === 'about:blank') return;
        const { pathname, search } = doc.location;
        if (pathname === '/lectures/') {
            // An early tap on Home's static menu can precede our load listener.
            history.replaceState(null, '', pathname + search);
            showLibrary(true);
            return;
        }
        if (pathname + search !== location.pathname + location.search) {
            history.replaceState(history.state, '', pathname + search);
        }
        document.title = page.title = doc.title || 'Lakewood Commons';
        if (canonical) canonical.href = doc.querySelector('link[rel="canonical"]')?.href || pathname;
    }

    function connectPage() {
        const doc = page.contentDocument;
        if (!doc || doc.URL === 'about:blank') {
            if (page.hidden) return;
            // A failed request can leave a browser error document in the frame.
            // Keep the library and active recording usable for another attempt.
            history.replaceState(null, '', libraryURL);
            showLibrary(true);
            const status = document.getElementById(player.hidden ? 'message' : 'player-status');
            status.hidden = false;
            status.textContent = loadError;
            return;
        }
        doc.addEventListener('click', event => {
            const link = ordinaryLink(event);
            if (link?.pathname !== '/lectures/') return;
            event.preventDefault();
            history.pushState(null, '', link.href);
            showLibrary(true);
        });
        doc.defaultView.addEventListener('luach-navigation-change', syncPage);
        doc.defaultView.addEventListener('popstate', syncPage);
        const title = doc.querySelector('title');
        if (title) new MutationObserver(syncPage).observe(title, { childList:true, characterData:true, subtree:true });
        syncPage();
    }

    function showSite() {
        header.hidden = library.hidden = true;
        document.body.classList.add('browsing-site');
        document.title = 'Lakewood Commons';
        window.scrollTo(0, 0);
        if (!page) {
            page = document.createElement('iframe');
            page.id = 'listening-page';
            page.title = document.title;
            page.allow = 'fullscreen; clipboard-write';
            page.addEventListener('load', connectPage);
            page.src = location.href;
            player.before(page);
        } else {
            page.hidden = false;
            if (page.contentDocument?.URL === location.href) syncPage();
            else page.contentWindow.location.replace(location.href);
        }
        page.focus();
    }

    header.addEventListener('click', event => {
        if (player.hidden) return;
        const link = ordinaryLink(event);
        if (!link || !['/', '/donate/'].includes(link.pathname)) return;
        event.preventDefault();
        libraryURL = location.href;
        const status = document.getElementById('player-status');
        if (status.textContent === loadError) status.textContent = '';
        history.pushState({ lecturePage:true }, '', link.href);
        showSite();
    });

    window.addEventListener('popstate', () => {
        if (history.state?.lecturePage) showSite();
        else showLibrary(false);
    });
}
