import 'dotenv/config';
import { mongoFromEnv } from './db/mongo';
import { createApp } from './app';

async function main() {
  const provider = mongoFromEnv();
  await provider.connect();
  await provider.getDataset(); // fail fast if the DB has not been seeded
  const port = Number(process.env.PORT || 4000);
  createApp(provider).listen(port, () => console.log(`ProfitPilot API on http://localhost:${port}/api/health`));
}
main().catch((e) => { console.error('Startup failed:', e.message); process.exit(1); });
