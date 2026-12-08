// هش رمز دقیقاً مطابق api.js اصلی «داروخانه من» (PBKDF2-SHA256، ۱۰۰٬۰۰۰ دور) تا رمزهای فعلی کاربران معتبر بمانند.
const enc = new TextEncoder();
export const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
export const rnd = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
export async function pbk(pw, saltHex, iterations = 100000) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations }, k, 256));
}
