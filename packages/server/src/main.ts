import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createApp} from './app.ts';
import {HouseholdStore} from './store.ts';

const root = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const dev = process.argv.includes('--dev');
const host = '127.0.0.1';
const port = Number(process.env.LIFESILO_PORT ?? 4820);
const dataDir = path.resolve(process.env.LIFESILO_DATA ?? path.join(root, 'data'));

const store = new HouseholdStore(dataDir);
await store.load();

const vite = dev
  ? await (await import('vite')).createServer({
      configFile: path.join(root, 'packages/ui/vite.config.ts'),
      server: {middlewareMode: true},
      appType: 'spa',
    })
  : null;

const server = createApp({store, uiDist: path.join(root, 'packages/ui/dist'), middleware: vite?.middlewares});

server.listen(port, host, () => {
  console.log(`LifeSilo on http://${host}:${port}/ (${dev ? 'development' : 'built interface'})`);
  console.log(`record: ${store.file}`);
});
