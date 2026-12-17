import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { startBridgeServer } from './ws/gateway.js';

const port = Number(process.env.ANTIGRAVITY_SPACE_PORT ?? 4177);
const cwd = process.env.ANTIGRAVITY_SPACE_CWD ?? process.cwd();
const dataDir = process.env.ANTIGRAVITY_SPACE_DATA_DIR ?? resolve(cwd, 'data');
const candidateWeb = resolve(cwd, 'web', 'dist');
const webDistDir = existsSync(candidateWeb) ? candidateWeb : undefined;

const bridge = await startBridgeServer({ port, cwd, dataDir, webDistDir });

const shutdown = async () => {
  await bridge.close();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
