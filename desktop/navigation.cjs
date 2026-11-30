const HOME = 'https://douglassnake.github.io/radar-guardamor/';
function isAppUrl(value) {
  try {
    const u = new URL(value);
    return u.origin === new URL(HOME).origin && u.pathname.startsWith('/radar-guardamor/') && !u.username && !u.password;
  } catch { return false; }
}
function isExternalUrl(value) {
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password;
  } catch { return false; }
}
module.exports = { HOME, isAppUrl, isExternalUrl };
