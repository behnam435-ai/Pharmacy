import { createApp } from './app.js';
import { runStartup } from './hooks.js';

const dataDir = process.env.DATA_DIR || './data';
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';           // پشت Caddy: فقط لوکال
const trustProxy = process.env.TRUST_PROXY === '1';      // پشت Caddy/nginx روشن شود

const { server, dbs, startScheduler } = createApp({ dataDir, trustProxy });
await runStartup({ pharmacyDb: dbs.pharmacy, financeDb: dbs.finance });
startScheduler();
server.listen(port, host, () => console.log(`pharmacy-merged listening on http://${host}:${port}  (data: ${dataDir})`));

const stop = () => { server.close(() => { dbs.close(); process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
