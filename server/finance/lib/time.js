// زمان فعلی به وقت تهران (بدون وابستگی به ساعت منطقهٔ سرور)
export function tehranNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const g = (t) => parts.find((p) => p.type === t).value;
  return {
    date: `${g('year')}-${g('month')}-${g('day')}`,
    hour: Number(g('hour')) + Number(g('minute')) / 60,
    iso: date.toISOString(),
  };
}
