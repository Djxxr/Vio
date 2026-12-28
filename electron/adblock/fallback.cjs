'use strict';

// Used until the engine is ready, or when it cannot be built.
const COSMETIC_CSS = `
/* Blokada — warstwa kosmetyczna */
iframe[id*="google_ads" i],
iframe[id*="ad_" i],
iframe[src*="doubleclick" i],
iframe[src*="googlesyndication" i],
iframe[src*="adnxs" i],
iframe[src*="taboola" i],
iframe[src*="outbrain" i],
ins.adsbygoogle,
div[id^="div-gpt-ad"],
div[id*="google_ads" i],
div[class*="ad-container" i],
div[class*="ad-wrapper" i],
div[class*="ad-slot" i],
div[class*="adsbox" i],
div[data-ad],
div[data-ad-slot],
div[data-google-query-id],
aside[class*="advert" i],
section[class*="advert" i],
[aria-label="Ads" i],
[aria-label="Advertisement" i],
[id*="taboola" i],
[class*="taboola" i],
[id*="outbrain" i],
[class*="outbrain" i],
[class*="sponsored-content" i],
[class*="rc-cta" i],
.adsbygoogle,
#ad,
#ads,
.ad-banner,
.ad-unit,
.advertisement,
.sponsored,
[data-testid="ad"],
/* YouTube */
ytd-ad-slot-renderer,
ytd-promoted-sparkles-web-renderer,
ytd-promoted-sparkles-text-search-renderer,
ytd-in-feed-ad-layout-renderer,
ytd-banner-promo-renderer,
ytd-statement-banner-renderer,
ytd-player-legacy-desktop-watch-ads-renderer,
ytd-action-companion-ad-renderer,
ytd-display-ad-renderer,
ytd-promoted-video-renderer,
ytd-ad-slot-renderer,
#masthead-ad,
#player-ads,
#offer-module,
.ytp-ad-module,
.ytp-ad-overlay-container,
.ytp-ad-progress-list,
.ytp-ad-message-container,
.video-ads,
.ytp-ad-player-overlay,
.ytp-ad-player-overlay-layout,
tp-yt-paper-dialog.ytd-popup-container,
ytd-mealbar-promo-renderer,
ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"],
ytm-promoted-sparkles-text-search-renderer,
ytm-companion-ad-renderer {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
  max-height: 0 !important;
  overflow: hidden !important;
  opacity: 0 !important;
}
`.trim();

// Only while the Ghostery engine is not available.
const YOUTUBE_PAGE_SCRIPT = `
(function () {
  if (window.__mojaYtBlock) return;
  window.__mojaYtBlock = true;
  var wasAd = false;
  var SEL = [
    'ytd-ad-slot-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-banner-promo-renderer',
    'ytd-action-companion-ad-renderer',
    'ytd-display-ad-renderer',
    'ytd-promoted-video-renderer',
    '#masthead-ad',
    '#player-ads'
  ].join(',');

  function tick() {
    try {
      document.querySelectorAll(SEL).forEach(function (el) {
        try { el.remove(); } catch (e) {}
      });
    } catch (e) {}
    var skip = document.querySelector(
      '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytp-ad-skip-button-container button'
    );
    if (skip) { try { skip.click(); } catch (e) {} }
    var player = document.querySelector('.html5-video-player');
    var video = document.querySelector('video.html5-main-video, video');
    var showing = player && player.classList.contains('ad-showing');
    if (showing && video) {
      wasAd = true;
      try {
        video.muted = true;
        video.playbackRate = 16;
        if (video.duration && isFinite(video.duration) && video.duration > 0) {
          video.currentTime = Math.max(0, video.duration - 0.15);
        }
      } catch (e) {}
    } else if (wasAd && video) {
      wasAd = false;
      try { video.playbackRate = 1; } catch (e) {}
    }
  }
  setInterval(tick, 900);
  tick();
})();
`.trim();

module.exports = { COSMETIC_CSS, YOUTUBE_PAGE_SCRIPT };
