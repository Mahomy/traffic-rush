(() => {
    'use strict';
    const ua = navigator.userAgent || '';
    const android = /Android/i.test(ua);
    const ios = /iPhone|iPad|iPod/i.test(ua) ||
        (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    const lowMemory = navigator.deviceMemory > 0 && navigator.deviceMemory <= 2;
    const fewCores = navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4;
    const economy = android && (lowMemory || fewCores);
    window.webRacerResolution = {
        configure(canvas, config) {
            const native = Math.max(1, Number(window.devicePixelRatio) || 1);
            const bounds = canvas.getBoundingClientRect();
            const pixelCap = Math.sqrt(3500000 / Math.max(1, bounds.width * bounds.height));
            config.devicePixelRatio = economy ? 1 :
                Math.max(1, Math.min(native, android || ios ? 3 : 2, pixelCap));
        }
    };
})();
