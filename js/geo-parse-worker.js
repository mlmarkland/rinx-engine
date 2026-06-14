/**
 * Off-main-thread GeoJSON parse for battle map boot (PR-D1B).
 */
self.onmessage = (event) => {
  try {
    const geo = JSON.parse(event.data);
    if (!geo || geo.type !== 'FeatureCollection' || !Array.isArray(geo.features)) {
      throw new Error('Invalid FeatureCollection');
    }
    self.postMessage({ ok: true, geo });
  } catch (err) {
    self.postMessage({ ok: false, error: err?.message || 'parse failed' });
  }
};