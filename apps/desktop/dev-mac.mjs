// Development only. The stable app never loads HTTP or depends on this server.
import { createServer } from 'vite';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const port = 5197;
const host = '127.0.0.1';
const origin = 'http://' + host + ':' + port;
const secret = randomBytes(32).toString('hex');
const nonce = randomBytes(16).toString('hex');
const cookie = 'bordo_dev_' + nonce + '=' + secret.slice(0, 32);
const binary = path.join(homedir(), 'Library/Application Support/BordoDev/Bordo Dev.app/Contents/MacOS/BordoDev');
const server = await createServer({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  cacheDir: path.join(root, 'node_modules/.vite-bordo-dev'),
  clearScreen: false,
  html: { cspNonce: nonce },
  server: { host, port, strictPort: true, cors: false, open: false, hmr: { host, clientPort: port } },
  plugins: [{
    name: 'bordo-native-session',
    enforce: 'pre',
    configureServer(vite) {
      vite.middlewares.use((req, res, next) => {
        const document = ['/index.html', '/index.html?mode=popover'].includes(req.url);
        const bootstrap = document && req.headers['x-bordo-session'] === secret.slice(0, 32);
        if (req.headers.host !== host + ':' + port ||
            (req.headers.origin && req.headers.origin !== origin) ||
            (!bootstrap && !req.headers.cookie?.split(/; */).includes(cookie))) {
          res.writeHead(403).end('Use o Bordo Dev.');
          return;
        }
        if (bootstrap) res.setHeader('Set-Cookie', cookie + '; Path=/; HttpOnly; SameSite=Strict');
        if (document) {
          res.setHeader('X-Bordo-Ready', secret.slice(32));
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Frame-Options', 'DENY');
        }
        next();
      });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        // Allow only Vite's nonced refresh preamble, keeping production CSP intact.
        return html.replace("script-src 'self' bordo:", "script-src 'self' 'nonce-" + nonce + "'")
          .replace("connect-src 'self' bordo: http://127.0.0.1:* ws://127.0.0.1:*", "connect-src 'self' ws://" + host + ':' + port);
      },
    },
  }],
});
await server.listen();
console.log('Bordo Dev · Vite local na porta', port);
const app = spawn(binary, [], { env: { ...process.env, BORDO_DEV_SESSION: secret }, stdio: 'inherit' });
app.once('error', async error => { console.error(error.message); await server.close(); process.exitCode = 1; });
app.once('exit', async code => { await server.close(); process.exitCode = code ?? 1; });
