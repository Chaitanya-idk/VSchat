import { env } from './env.js';
import { buildApp } from './app.js';
import { ensureBuckets } from './storage.js';
import { initRealtime } from './realtime.js';
import { startExpirySweeper } from './expiry.js';

const app = await buildApp();

await ensureBuckets().catch((e) => console.error('⚠️  Could not verify Supabase storage buckets:', e?.message ?? e));

initRealtime(app.server);
startExpirySweeper();
await app.listen({ port: env.PORT, host: '0.0.0.0' });
console.log(`🚀 VSChat API listening on http://localhost:${env.PORT}`);
