// Direct YouTube Playables SDK integration. No platform autodetection or third-party adapter.
(() => {
    'use strict';
    const sdk = window.ytgame;
    const inPlayables = !!(sdk && sdk.IN_PLAYABLES_ENV);
    const localKey = 'traffic-rush-youtube-save';
    let instance, receiver, sendUnity, loopPaused = false, paused = false;
    let audioEnabled = sdk ? sdk.system.isAudioEnabled() : true;
    let language = 'en', saveData = '', saveEnvelope = {}, prepared = false, ready = false;
    let adPending = false, saveChain = Promise.resolve();
    const pendingMessages = [];
    const canvas = document.getElementById('canvas');

    function send(method, value) {
        if (!receiver || !sendUnity) { pendingMessages.push([method, value]); return; }
        sendUnity(receiver, method, value);
    }
    function sendState() {
        send('ReceiveState', JSON.stringify({ paused, audioEnabled }));
    }
    function applyLoop() {
        if (!instance || loopPaused === paused) return;
        if (paused) instance.Module.pauseMainLoop();
        else instance.Module.resumeMainLoop();
        loopPaused = paused;
    }
    function flushMessages() {
        if (paused || !sendUnity || !receiver) return;
        while (pendingMessages.length) {
            const [method, value] = pendingMessages.shift();
            send(method, value);
        }
    }
    function result(method, value) {
        // In particular, a reward must not revive the car while the host is still paused.
        if (paused) pendingMessages.push([method, value]);
        else send(method, value);
    }
    if (sdk) {
        sdk.system.onPause(() => {
            paused = true;
            // Unity flushes progress and releases held controls before its frame loop stops.
            sendState();
            applyLoop();
        });
        sdk.system.onResume(() => {
            paused = false;
            sendState();
            flushMessages();
            applyLoop();
        });
        sdk.system.onAudioEnabledChange(enabled => {
            audioEnabled = !!enabled;
            sendState();
        });
    }
    for (const type of ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup',
        'mousemove', 'touchstart', 'touchend', 'touchmove', 'wheel', 'keydown', 'keyup']) {
        window.addEventListener(type, event => {
            if (!paused || ![canvas, document, document.body, window].includes(event.target)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, { capture: true, passive: false });
    }
    function timeout(promise, milliseconds) {
        let timer;
        return Promise.race([promise, new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('SDK request timed out')), milliseconds);
        })]).finally(() => clearTimeout(timer));
    }
    function decodeSave(raw) {
        if (!raw) return '';
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid save');
        // Preserve progress from earlier releases that used a keyed storage envelope.
        if (Object.prototype.hasOwnProperty.call(data, 'saves')) {
            saveEnvelope = data;
            return typeof data.saves === 'string' ? data.saves : JSON.stringify(data.saves || {});
        }
        saveEnvelope = {};
        return raw;
    }
    window.webRacerYouTube = {
        async prepare() {
            if (prepared) return;
            const locale = inPlayables ? timeout(Promise.resolve().then(() => sdk.system.getLanguage()), 10000)
                .catch(() => 'en') : Promise.resolve(navigator.language || 'en');
            const data = inPlayables ? timeout(Promise.resolve().then(() => sdk.game.loadData()), 15000)
                : Promise.resolve(localStorage.getItem(localKey) || '');
            const values = await Promise.all([locale, data]);
            language = String(values[0] || 'en').toLowerCase().slice(0, 2);
            saveData = decodeSave(values[1]);
            prepared = true;
        },
        attachUnity(unity) { instance = unity; applyLoop(); },
        register(name, sender) {
            receiver = name;
            sendUnity = sender;
            // Discard old state snapshots: only the most recent state matters at boot.
            for (let i = pendingMessages.length - 1; i >= 0; --i)
                if (pendingMessages[i][0] === 'ReceiveState') pendingMessages.splice(i, 1);
            sendState();
            flushMessages();
        },
        language: () => language,
        loadData: () => saveData,
        gameReady() {
            if (ready) return;
            window.webRacerHideLoading();
            if (sdk) sdk.game.gameReady();
            ready = true;
        },
        save(data, requestId) {
            saveChain = saveChain.then(async () => {
                try {
                    if (!prepared) throw new Error('Progress has not loaded');
                    const payload = JSON.stringify({ ...saveEnvelope, saves: data });
                    if (inPlayables) await sdk.game.saveData(payload);
                    else localStorage.setItem(localKey, payload);
                    saveData = data;
                    // Save acknowledgements must reach Unity even during host pause,
                    // so a newer dirty snapshot can be flushed before eviction.
                    send('ReceiveSaveResult', JSON.stringify({ id: requestId, success: true }));
                } catch (error) {
                    console.warn('Progress save failed', error);
                    send('ReceiveSaveResult', JSON.stringify({ id: requestId, success: false }));
                }
            });
        },
        async requestAd(rewardId) {
            if (adPending || !ready || !inPlayables || !sdk.ads) {
                if (rewardId) result('ReceiveReward', 'false');
                return;
            }
            adPending = true;
            let earned = false;
            try {
                if (rewardId) earned = (await sdk.ads.requestRewardedAd(rewardId)) === true;
                else await sdk.ads.requestInterstitialAd();
            } catch (error) { console.warn('Ad request failed', error); }
            finally { adPending = false; }
            if (rewardId) result('ReceiveReward', String(earned));
            // Never resume the game here: only the SDK resume callback owns that state.
        },
        deviceOS() {
            const ua = navigator.userAgent || '';
            if (/Android/i.test(ua)) return 'android';
            if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
            if (/Windows/i.test(ua)) return 'windows';
            if (/Mac/i.test(ua)) return 'macos';
            if (/Linux/i.test(ua)) return 'linux';
            return 'other';
        }
    };
})();
