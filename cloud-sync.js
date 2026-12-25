/* Invalidation only. Realtime never supplies a row, a revision or an edit.
   Each consumer re-reads the authenticated RPC and enforces its own guards. */
(function (root) {
    'use strict';
    function watch({client, password, scope, refresh, interval = 20000}) {
        const inert = {stop() {}, wake() {}};
        if (root.DESI_OFFLINE || root.DESI_BUILD_CONFIG?.liveSync !== true) return inert;
        const recipient = scope === 'shared';
        let stopped = false, parked = false, busy = false, pending = false, failures = 0;
        let tick, debounce, renew, reconnect, current, opening, retryMs = 5000;
        const events = [];
        let rejected;
        const denied = error => /^(28000|28P01)$/.test(error?.code || '');
        function credential() {
            const value = password();
            if (!value || value === rejected) return null;
            rejected = null;
            return value;
        }
        const dormant = () => stopped || parked || document.visibilityState === 'hidden' || root.navigator?.onLine === false;
        const listen = (node, type, fn) => {
            node.addEventListener(type, fn);
            events.push(() => node.removeEventListener(type, fn));
        };
        function disconnect() {
            clearTimeout(renew);
            clearTimeout(reconnect); reconnect = 0;
            const old = current;
            current = null;
            opening?.abort();
            opening = null;
            if (old) {
                try { Promise.resolve(old.api.removeChannel(old.channel)).catch(() => {}); } catch {}
            }
        }
        function later(delay) {
            clearTimeout(tick);
            if (delay && !stopped && !parked) tick = setTimeout(() => wake('timer'), delay);
        }
        function wake(reason = 'return') {
            if (dormant()) return;
            if (busy) { pending = true; return; }
            // Keep the first timer so a burst cannot postpone a check indefinitely.
            if (!debounce) debounce = setTimeout(() => { debounce = 0; void run(reason); }, 150);
        }
        async function run(reason) {
            if (dormant()) return;
            const pw = recipient ? null : credential();
            if (!recipient && !pw) { disconnect(); later(60000); return; }
            if (busy) { pending = true; return; }
            busy = true;
            clearTimeout(tick);
            let delay = interval;
            try {
                void connect();
                const applied = await refresh(reason);
                if (applied === false) delay = 2000;
                failures = 0;
            } catch (err) {
                // Keep the last good screen. No password prompts in the background.
                failures = Math.min(failures + 1, 4);
                delay = Math.min(120000, (interval || 15000) * (2 ** failures));
                if (!recipient && denied(err)) { rejected = pw; disconnect(); }
            } finally {
                busy = false;
                later(delay);
                if (pending) { pending = false; wake('queued'); }
            }
        }
        function retry() {
            if (stopped || parked) return;
            clearTimeout(reconnect); reconnect = 0;
            reconnect = setTimeout(() => { reconnect = 0; void connect(); }, retryMs);
            retryMs = Math.min(120000, retryMs * 2);
        }
        async function connect() {
            if (recipient || dormant() || current || opening || reconnect) return;
            const controller = new AbortController();
            opening = controller;
            const timeout = setTimeout(() => controller.abort(), 10000);
            let pw;
            try {
                pw = credential();
                if (!pw) return;
                const api = client();
                if (!api?.channel || !api.rpc) return;
                const {data:topic, error} = await api.rpc('desi_sync_topic_v1', {_master_pw:pw})
                    .abortSignal(controller.signal);
                if (opening !== controller || dormant() || pw !== password()) return;
                if (denied(error)) { rejected = pw; return; }
                if (error || !/^desi-sync:[0-9a-f-]{36}$/.test(topic || '')) { retry(); return; }
                const channel = api.channel(topic, {config:{private:true}});
                current = {api, channel};
                // Renew authorization periodically, including after a password rotation.
                renew = setTimeout(() => { disconnect(); void connect(); }, 600000);
                channel.on('broadcast', {event:scope}, () => {
                    if (current?.channel === channel) wake('broadcast');
                }).subscribe(status => {
                    if (current?.channel !== channel) return;
                    if (status === 'SUBSCRIBED') {
                        retryMs = 5000;
                        wake('connected'); // cover the gap between first read and join
                    } else if (['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)) {
                        disconnect(); retry();
                    }
                });
            } catch (error) {
                if (opening === controller) {
                    disconnect();
                    if (denied(error)) rejected = pw;
                    else retry();
                }
            } finally {
                clearTimeout(timeout);
                if (opening === controller) opening = null;
            }
        }
        function park() {
            parked = true;
            clearTimeout(tick); clearTimeout(debounce); debounce = 0;
            disconnect();
        }
        function resume() {
            parked = false;
            if (dormant()) return;
            void connect();
            wake('return');
        }
        function stop() {
            stopped = true;
            park();
            events.splice(0).forEach(off => off());
        }
        listen(root, 'pagehide', park);
        listen(root, 'pageshow', resume);
        listen(root, 'offline', park);
        listen(root, 'online', resume);
        listen(root, 'focus', () => wake('focus'));
        listen(document, 'visibilitychange', () => document.visibilityState === 'hidden' ? park() : resume());
        later(interval);
        void connect();
        return {stop, wake};
    }
    root.DesiSync = Object.freeze({watch});
})(globalThis);
