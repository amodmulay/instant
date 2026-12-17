// Receives anonymous counters (t: splash|band) and opt-in feature events (e). Always answers 204.
const { rpc, ctx, readBody } = require('./_lib');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
  try {
    const c = ctx(req), b = readBody(req);
    if (!c.bot) {
      if (b.t === 'splash' || b.t === 'band') {
        await rpc('instant_impr', {
          p_placement: b.t, p_hash: c.hash, p_country: c.country, p_platform: String(b.pf || ''),
          p_sponsors: Array.isArray(b.s) ? b.s.slice(0, 4).map(String) : [],
          p_ms: Math.max(0, Math.min(60000, b.ms | 0)), p_skipped: !!b.sk,
        });
      } else if (typeof b.e === 'string' && UUID.test(String(b.cid))) {
        await rpc('instant_event', {
          p_cid: b.cid, p_country: c.country, p_platform: String(b.pf || ''), p_standalone: !!b.sa,
          p_name: b.e.slice(0, 32), p_prop: b.p && b.p.n ? String(b.p.n).slice(0, 24) : '',
        });
      }
    }
  } catch (e) { console.error(e.message); }
  res.statusCode = 204; res.end();
};
