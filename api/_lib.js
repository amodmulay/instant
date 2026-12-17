const crypto = require('crypto');
const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, ANALYTICS_SALT } = process.env;

async function rpc(fn, args) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}` },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`rpc ${fn} ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

// Country comes from the platform header. The visitor hash mixes IP + user agent with a salt that changes daily,
// so it can only count unique visitors within one UTC day. The IP itself is never stored or forwarded.
function ctx(req) {
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || (req.socket && req.socket.remoteAddress) || '';
  const ua = req.headers['user-agent'] || '';
  const day = new Date().toISOString().slice(0, 10);
  return {
    hash: crypto.createHmac('sha256', `${ANALYTICS_SALT}|${day}`).update(`${ip}|${ua}`).digest('hex'),
    country: String(req.headers['x-vercel-ip-country'] || 'XX').toUpperCase(),
    bot: !ua || /bot|crawl|spider|headless|lighthouse|preview|monitor|curl|python/i.test(ua),
  };
}

function readBody(req) {
  let b = req.body;
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  return b && typeof b === 'object' ? b : {};
}

module.exports = { rpc, ctx, readBody };
