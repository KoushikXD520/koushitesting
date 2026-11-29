import { once } from 'node:events';
import { createServer as createViteServer } from 'vite';
import { createWorkspaceServer } from '../server/index.js';

const backend = createWorkspaceServer();
let frontend;
try {
  backend.listen(0, '127.0.0.1');
  await once(backend, 'listening');
  frontend = await createViteServer({
    server: {
      port: Number(process.env.PORT || 3000),
      proxy: {
        '/api/': { target: `http://127.0.0.1:${backend.address().port}` }
      }
    }
  });
  await frontend.listen();
  frontend.printUrls();

  async function stop() {
    await frontend.close();
    backend.close();
  }
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
} catch (error) {
  await frontend?.close();
  backend.close();
  throw error;
}
