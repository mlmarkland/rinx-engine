/**
 * Deferred heavy bundles — battle map (Leaflet + geojson) and targeting engine.
 * Boots on viewport, hash, nav intent, or map-driving UI (see main.js pending sync).
 */
(function () {
  const V = '20260614-1a-17';
  window.RINX_ASSET_V = V;
  const LEAFLET_CSS = `/vendor/leaflet/leaflet.css?v=${V}`;
  const LEAFLET_JS = `/vendor/leaflet/leaflet.js?v=${V}`;
  const GEO_URL = `/data/cd118.geojson?v=${V}`;
  const IS_MOBILE_LAYOUT = window.matchMedia('(max-width: 767px)').matches;
  const MAP_ROOT_MARGIN = IS_MOBILE_LAYOUT ? '120px' : '400px';
  const MAP_INTERSECTION_THRESHOLD = IS_MOBILE_LAYOUT ? 0.1 : 0;

  let battleMapPromise = null;
  let targetingPromise = null;
  let bootPromise = null;
  let prefetchedGeoText = null;
  let prefetchStarted = false;
  const pendingAssets = new Map();

  function loadStylesheet(href) {
    const existing = document.querySelector(`link[rel="stylesheet"][href="${href}"], link[rel="stylesheet"][href^="${href.split('?')[0]}"]`);
    if (existing) {
      if (existing.sheet || existing.getAttribute('data-loaded') === '1') return Promise.resolve();
      if (pendingAssets.has(href)) return pendingAssets.get(href);
    }

    const promise = new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.onload = () => {
        link.setAttribute('data-loaded', '1');
        pendingAssets.delete(href);
        resolve();
      };
      link.onerror = () => {
        pendingAssets.delete(href);
        link.remove();
        reject(new Error(`stylesheet failed: ${href}`));
      };
      document.head.appendChild(link);
    });
    pendingAssets.set(href, promise);
    return promise;
  }

  function loadScript(src) {
    const base = src.split('?')[0];
    const existing = document.querySelector(`script[src="${src}"], script[src^="${base}"]`);
    if (existing) {
      if (existing.getAttribute('data-loaded') === '1') return Promise.resolve();
      if (pendingAssets.has(src)) return pendingAssets.get(src);
      existing.remove();
    }

    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => {
        script.setAttribute('data-loaded', '1');
        pendingAssets.delete(src);
        resolve();
      };
      script.onerror = () => {
        pendingAssets.delete(src);
        script.remove();
        reject(new Error(`script failed: ${src}`));
      };
      document.body.appendChild(script);
    });
    pendingAssets.set(src, promise);
    return promise;
  }

  function prefetchUrl(url) {
    return fetch(url, { cache: 'default', credentials: 'same-origin' }).catch(() => null);
  }

  function startBattleMapPrefetch() {
    if (prefetchStarted || !document.getElementById('battle-map')) return;
    prefetchStarted = true;

    loadStylesheet(LEAFLET_CSS).catch(() => {});
    prefetchUrl(LEAFLET_JS);
    prefetchUrl(`/js/district-map.js?v=${V}`);
    prefetchUrl(GEO_URL).then(async (res) => {
      if (res?.ok) prefetchedGeoText = await res.text();
    }).catch(() => {});
  }

  function startIdleBattleMapPrefetch() {
    if (prefetchStarted || !document.getElementById('battle-map')) return;

    const run = () => startBattleMapPrefetch();

    if ('requestIdleCallback' in window) {
      requestIdleCallback(run, { timeout: 2500 });
    } else {
      setTimeout(run, 1200);
    }
  }

  window.rinxGetPrefetchedGeoText = function rinxGetPrefetchedGeoText() {
    return prefetchedGeoText;
  };

  window.rinxClearPrefetchedGeoText = function rinxClearPrefetchedGeoText() {
    prefetchedGeoText = null;
  };

  window.rinxEnsureBattleMap = function rinxEnsureBattleMap() {
    if (!document.getElementById('battle-map')) return Promise.resolve();
    if (battleMapPromise) return battleMapPromise;

    battleMapPromise = loadStylesheet(LEAFLET_CSS)
      .then(() => loadScript(LEAFLET_JS))
      .then(() => {
        if (typeof window.L === 'undefined') {
          throw new Error('Leaflet did not initialize (window.L missing)');
        }
        return loadScript(`/js/district-map.js?v=${V}`);
      })
      .then(() => {
        if (!window.districtMap) {
          throw new Error('district-map.js did not register window.districtMap');
        }
      })
      .catch((err) => {
        battleMapPromise = null;
        console.error('[RINX] Battle map bundle failed to load', err);
        throw err;
      });
    return battleMapPromise;
  };

  function verifyTargetingEngine() {
    if (window.RINX_TARGETING_ENGINE_V && window.RINX_TARGETING_ENGINE_V !== V) {
      console.warn(
        `[RINX] targeting-engine version ${window.RINX_TARGETING_ENGINE_V} != ${V} — ARM panel deferred`
      );
      return false;
    }
    if (typeof window.rinxArmPollReady !== 'function') {
      throw new Error('targeting-engine missing poll');
    }
    return true;
  }

  window.rinxEnsureTargetingEngine = function rinxEnsureTargetingEngine() {
    if (!document.getElementById('targeting-engine')) return Promise.resolve();
    if (targetingPromise) return targetingPromise;

    targetingPromise = loadScript(`/js/targeting-engine.js?v=${V}`)
      .then(() => {
        if (!verifyTargetingEngine()) return null;
      })
      .catch((err) => {
        targetingPromise = null;
        console.error('[RINX] Targeting engine failed to load', err);
        throw err;
      });
    return targetingPromise;
  };

  window.rinxBootBattleMap = function rinxBootBattleMap() {
    if (!document.getElementById('battle-map')) return Promise.resolve();
    if (bootPromise) return bootPromise;

    bootPromise = window.rinxEnsureBattleMap()
      .then(() => {
        if (typeof window.rinxFinishBattleMapBoot === 'function') {
          return window.rinxFinishBattleMapBoot();
        }
      })
      .catch((err) => {
        if (!window.districtMap?.isReady?.()) {
          bootPromise = null;
        }
        if (typeof window.rinxOnBattleMapBootFailed === 'function') {
          window.rinxOnBattleMapBootFailed(err);
        }
        throw err;
      });
    return bootPromise;
  };

  window.rinxBootTargetingEngine = function rinxBootTargetingEngine() {
    const targeting = window.rinxEnsureTargetingEngine();
    window.rinxEnsureBattleMap().catch(() => {});
    return targeting;
  };

  function hashWantsMap() {
    const id = (location.hash || '').replace(/^#/, '').split(/[?&]/)[0];
    return id === 'battle-map' || id === 'targeting-engine';
  }

  function observeSection(id, loader) {
    const el = document.getElementById(id);
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        loader();
      }
    }, { rootMargin: MAP_ROOT_MARGIN, threshold: MAP_INTERSECTION_THRESHOLD });
    io.observe(el);
  }

  function wireNavIntent() {
    document.querySelectorAll('a[href="#battle-map"], a[href="#targeting-engine"]').forEach((link) => {
      const href = link.getAttribute('href');
      const prefetchIfMobile = () => {
        if (IS_MOBILE_LAYOUT) startBattleMapPrefetch();
      };
      const warmBundle = () => {
        prefetchIfMobile();
        if (href === '#targeting-engine') {
          window.rinxBootTargetingEngine().catch(() => {});
        } else {
          window.rinxEnsureBattleMap().catch(() => {});
        }
      };
      const bootBundle = () => {
        prefetchIfMobile();
        if (href === '#targeting-engine') {
          window.rinxBootTargetingEngine().catch(() => {});
        } else {
          window.rinxBootBattleMap().catch(() => {});
        }
      };
      link.addEventListener('mouseenter', warmBundle, { once: true, passive: true });
      link.addEventListener('touchstart', warmBundle, { once: true, passive: true });
      link.addEventListener('click', bootBundle, { passive: true });
    });
  }

  function onBattleMapVisible() {
    if (IS_MOBILE_LAYOUT) startBattleMapPrefetch();
    window.rinxBootBattleMap().catch(() => {});
  }

  function startMobileTargetingPrefetch() {
    if (!IS_MOBILE_LAYOUT || !document.getElementById('targeting-engine')) return;
    prefetchUrl(`/js/targeting-engine.js?v=${V}`);
    const boot = () => window.rinxEnsureTargetingEngine().catch(() => {});
    if ('requestIdleCallback' in window) {
      requestIdleCallback(boot, { timeout: 1200 });
    } else {
      setTimeout(boot, 600);
    }
  }

  function onTargetingVisible() {
    window.rinxEnsureTargetingEngine().catch(() => {});
    if (IS_MOBILE_LAYOUT) startBattleMapPrefetch();
    else window.rinxEnsureBattleMap().catch(() => {});
  }

  if (document.getElementById('battle-map')) {
    if (!IS_MOBILE_LAYOUT) {
      startIdleBattleMapPrefetch();
    }
    observeSection('battle-map', onBattleMapVisible);
    observeSection('targeting-engine', onTargetingVisible);
    startMobileTargetingPrefetch();
    wireNavIntent();
    if (hashWantsMap()) {
      if ((location.hash || '').includes('targeting-engine')) {
        window.rinxBootTargetingEngine().catch(() => {});
      } else {
        window.rinxBootBattleMap().catch(() => {});
      }
    }
    window.addEventListener('hashchange', () => {
      if (!hashWantsMap()) return;
      if ((location.hash || '').includes('targeting-engine')) {
        window.rinxBootTargetingEngine().catch(() => {});
      } else {
        window.rinxBootBattleMap().catch(() => {});
      }
    });
  }
})();