/* Recipient views never use a master credential. Check metadata only, and keep
   the current project, ROI tools and any collection downloads intact. */
(function (root) {
    'use strict';
    const messages = {
        '共有プロジェクトの新版があります。': 'A newer version of this project is available.',
        '共有フォルダが更新されました。': 'The shared folder has changed.',
        '最新版を新しいタブで開く': 'Open the latest version in a new tab',
        'この通知を閉じる': 'Dismiss this notice',
    };
    root.AppI18n?.register('share-live', messages, {scoped: true});

    let current;
    function stop() {
        const old = current;
        current = null;
        old?.watcher?.stop();
        old?.notice?.remove();
    }
    function notify(kind, slug) {
        const message = kind === 'folder' ? '共有フォルダが更新されました。' : '共有プロジェクトの新版があります。';
        const box = document.createElement('aside');
        box.setAttribute('role', 'status');
        box.id = 'shared-version-notice';
        box.style.cssText = 'position:fixed;right:16px;bottom:30px;max-width:calc(100vw - 32px);' +
            'display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;border-radius:8px;' +
            'color:#eff6ff;background:#173a5f;font-size:13px;box-shadow:0 3px 14px #0003;';
        box.style.zIndex = kind === 'folder' ? '100000' : '9900';
        function part(tag, label) {
            const node = document.createElement(tag);
            if (root.AppI18n) root.AppI18n.setText(node, label, null, 'share-live');
            else node.textContent = label;
            box.appendChild(node);
            return node;
        }
        part('span', message);
        // Build a fresh share URL; don't copy query parameters, credentials or
        // the context of an embedded preview into the new tab.
        const link = part('a', '最新版を新しいタブで開く');
        const url = new URL(root.location.href);
        url.search = '';
        url.hash = kind + '=' + encodeURIComponent(slug);
        link.href = url.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.style.cssText = 'text-decoration:underline;color:#bfdbfe;font-weight:600;';
        const close = part('button', 'この通知を閉じる');
        close.type = 'button';
        close.addEventListener('click', () => box.remove());
        document.body.appendChild(box);
        return box;
    }

    function watch(api, kind, slug, active, check) {
        if (!root.DesiSync || root.DESI_OFFLINE || !slug) return;
        const view = current = {};
        const valid = () => current === view && active();
        view.watcher = root.DesiSync.watch({
            client: () => api._rawClient(), password: () => null, scope: 'shared',
            async refresh() {
                if (!valid()) { view.watcher?.stop(); return; }
                try {
                    const changed = await check(valid);
                    if (!valid() || !changed) return;
                    view.notice = notify(kind, slug);
                    view.watcher?.stop();
                } catch (error) {
                    // Never loop on an invalid session or open a password prompt.
                    if (/^(28000|28P01|P0002|PGRST202)$/.test(error?.code || '')) view.watcher?.stop();
                    else throw error;
                }
            },
        });
    }

    function project(app, api, expired) {
        stop();
        const source = app.project, session = app.shareMode, baseline = source?.__shareRevision;
        if (!source?.__share || !session?.token || app.offline || app._previewMode ||
            !Number.isSafeInteger(baseline) || baseline < 0 || !api.getSharedRevision) return;
        watch(api, 'share', session.slug,
            () => app.project === source && app.shareMode === session && !expired(),
            async () => {
                const revision = await api.getSharedRevision(session.token);
                return Number.isSafeInteger(revision) && revision > baseline;
            });
    }

    function folder({host, payload, renderDoc, load, api}) {
        stop();
        const slug = new URLSearchParams(root.location.hash.slice(1)).get('folder')?.trim();
        if (!slug || !root.DesiSync || root.DESI_OFFLINE) return;
        let touched = false;
        // Once a user works with a ZIP selection, downloads, a password dialog
        // or a file picker, the original collection stays mounted for this tab.
        function guard(node) {
            const preserve = () => { touched = true; };
            node.addEventListener('change', preserve, true);
            node.addEventListener('click', event => {
                if (event.target.closest('[data-collection-controls], input')) preserve();
            }, true);
        }
        const signature = data => JSON.stringify([data.name, data.index_doc]);
        let last = signature(payload);
        guard(host);
        watch(api, 'folder', slug, () => host.isConnected, async valid => {
            const next = await load();
            if (!valid() || !Array.isArray(next?.index_doc?.children)) return;
            const key = signature(next);
            if (key === last) return;
            if (touched || host.contains(document.activeElement) ||
                host.querySelector('[data-collection-password], [data-collection-downloads] > *, input:disabled, input:not(:checked)')) return true;
            // Prepare the listing before retiring the old one. A malformed
            // response or failed mount must not blank the current screen.
            const fresh = host.cloneNode(false);
            renderDoc(next, fresh);
            guard(fresh);
            const top = host.scrollTop;
            host.replaceWith(fresh);
            host = fresh;
            host.scrollTop = top;
            last = key;
        });
    }
    root.ShareLive = {project, folder, stop};
})(globalThis);
