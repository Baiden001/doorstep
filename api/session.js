// /api/session
//   GET     -> { admin: true|false }   (is this browser signed in?)
//   POST    { password } -> signs in (sets a secure cookie for 30 days)
//   DELETE  -> signs out
const { HttpError, send, readBody, handler, clientIp, rateLimit, makeSession, clearSession, isAdmin, passwordMatches } = require('./_lib/util');

module.exports = handler({
  async GET(req, res) {
    send(res, 200, { admin: isAdmin(req) });
  },

  async POST(req, res) {
    if (!(await rateLimit('rl:login:' + clientIp(req), 10, 900)))
      throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    const { password } = await readBody(req);
    if (!process.env.ADMIN_PASSWORD) throw new HttpError(503, 'ADMIN_PASSWORD is not set in Vercel.');
    if (!passwordMatches(password)) throw new HttpError(401, 'Wrong password.');
    send(res, 200, { admin: true }, { 'Set-Cookie': makeSession() });
  },

  async DELETE(req, res) {
    send(res, 200, { admin: false }, { 'Set-Cookie': clearSession() });
  }
});
