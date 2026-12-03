// /api/promos
//   GET ?code=X      public: check a code -> { code, type, value, label }
//   GET              admin:  list all codes with how often each was used
//   POST             admin:  create or update a code
//   DELETE ?code=X   admin:  remove a code
const { send, readBody, handler, clientIp, rateLimit, requireAdmin, isAdmin, HttpError } = require('./_lib/util');
const P = require('./_lib/promos');

module.exports = handler({
  async GET(req, res) {
    const code = new URL(req.url, 'http://x').searchParams.get('code');
    if (code == null) {
      requireAdmin(req);
      return send(res, 200, { promos: await P.listPromos() });
    }
    if (!isAdmin(req) && !(await rateLimit('rl:promo:' + clientIp(req), 20, 600)))
      throw new HttpError(429, 'Too many tries. Please wait a few minutes.');
    const p = await P.validPromo(code);
    if (!p) throw new HttpError(400, 'Enter a code.');
    send(res, 200, { code: p.code, type: p.type, value: p.value, label: P.promoLabel(p) });
  },

  async POST(req, res) {
    requireAdmin(req);
    send(res, 200, { promo: await P.savePromo(await readBody(req)) });
  },

  async DELETE(req, res) {
    requireAdmin(req);
    await P.deletePromo(new URL(req.url, 'http://x').searchParams.get('code'));
    send(res, 200, { ok: true });
  }
});
