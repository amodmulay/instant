// Counted sponsor click: /api/c?s=<sponsor id>. The destination is looked up server-side (no open redirect).
const { rpc, ctx } = require('./_lib');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  let to = '/';
  try {
    const c = ctx(req), s = String((req.query && req.query.s) || '').slice(0, 40);
    const pf = /iPhone|iPad|iPod/.test(req.headers['user-agent'] || '') ? 'ios' : /Android/.test(req.headers['user-agent'] || '') ? 'android' : 'desktop';
    const url = await rpc('instant_click', { p_sponsor: s, p_country: c.country, p_platform: pf, p_count: !c.bot });
    if (url) to = url;
  } catch (e) { console.error(e.message); }
  res.statusCode = 302; res.setHeader('Location', to); res.end();
};
