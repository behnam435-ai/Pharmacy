// وضعیت آنلاین: هر همگام‌سازی (/api/sync، هر ~۴۵ ثانیه وقتی اپ باز است) زمان آخرین فعالیت را ثبت می‌کند.
export const ONLINE_MS = 2 * 60 * 1000;
export const touch = (db, uid, now = Date.now()) =>
  db.prepare('INSERT INTO presence(uid, ts) VALUES(?1,?2) ON CONFLICT(uid) DO UPDATE SET ts=?2').bind(uid, now).run();
export async function onlineIds(db, now = Date.now()) {
  const { results } = await db.prepare('SELECT uid FROM presence WHERE ts > ?1 ORDER BY uid').bind(now - ONLINE_MS).all();
  return results.map((r) => r.uid);
}
