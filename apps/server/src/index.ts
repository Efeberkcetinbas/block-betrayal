import { createGameServer } from './createServer';
import { loadConfig } from './config';
import { log } from './logger';

const config = loadConfig();
const server = createGameServer(config);

server.listen(config.port).then((port) => {
  log.info(`Block Betrayal server listening on :${port} (production=${config.production})`);
  log.info('Allowed origins:', config.allowedOrigins.join(', '));
});

const shutdown = (signal: string) => {
  log.info(`${signal} received, shutting down`);
  server.close().finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
