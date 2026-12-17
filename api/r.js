// Report data. Token is sent in a header (never in a URL). Admin token sees everything; a sponsor token sees only that sponsor.
const { rpc } = require('./_lib');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', 'application/json');
  try {
    const d = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
    const out = await rpc('instant_report', { p_token: String(req.headers['x-report-token'] || ''), p_from: d(req.query.from), p_to: d(req.query.to) });
    res.statusCode = out && out.error ? 403 : 200; res.end(JSON.stringify(out));
  } catch (e) { console.error(e.message); res.statusCode = 500; res.end('{"error":"unavailable"}'); }
};
