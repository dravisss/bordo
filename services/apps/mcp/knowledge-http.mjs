/** Standalone loopback adapter. Never mount this route inside the network-accessible API. */
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { userInfo } from 'node:os';
import {
  isWrite,
  operationFor,
  parseAllowlist,
  readKnowledge,
} from '@bordo/client/local-knowledge';

export const configFile = join(
  userInfo().homedir,
  'Library/Application Support/BordoNext/intelligence/knowledge-http.json',
);
const port = 3317;
const capacity = 64 * 1024;
export function config() {
  const info = lstatSync(configFile);
  if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0)
    throw Error('Configuração de memória não é exclusiva do usuário.');
  const value = JSON.parse(readFileSync(configFile, 'utf8'));
  if (
    !Array.isArray(value.projects) ||
    !value.projects.length ||
    value.projects.length > 200 ||
    !value.projects.every((p) => typeof p === 'string' && !p.includes(',')) ||
    typeof value.token !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(value.token)
  )
    throw Error('Configuração de memória inválida.');
  const allowed = parseAllowlist(value.projects.join(','));
  if (allowed.size !== value.projects.length) throw Error('Confira os projetos na configuração.');
  return { allowed, write: value.write === true, token: value.token };
}
export function makeHandler(load = config, run) {
  let pending = 0;
  return async function handle(req, res) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    function reply(status, value) {
      res.writeHead(status);
      res.end(JSON.stringify(value));
    }
    const refuse = (status) => reply(status, { error: 'request_denied' });
    if (
      req.headers.host !== '127.0.0.1:' + port ||
      req.headers.origin !== undefined ||
      req.headers['sec-fetch-site']
    )
      return refuse(403);
    if (req.method !== 'POST') return refuse(405);
    let settings;
    try {
      settings = load();
    } catch {
      return refuse(503);
    }
    const expected = Buffer.from('Bearer ' + settings.token);
    const auth = Buffer.from(req.headers.authorization || '');
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) return refuse(401);
    const match = /^\/api\/v1\/knowledge\/([a-z_-]+)$/.exec(req.url || '');
    const operation = match && operationFor(match[1]);
    if (!operation) return refuse(404);
    if (isWrite(operation) && !settings.write) return refuse(403);
    if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || ''))
      return refuse(415);
    if (pending >= 2) return refuse(429);
    pending++;
    try {
      let length = 0;
      const chunks = [];
      for await (const chunk of req) {
        length += chunk.length;
        if (length > capacity) return refuse(413);
        chunks.push(chunk);
      }
      let args;
      try {
        args = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return refuse(400);
      }
      if (!args || Array.isArray(args) || typeof args !== 'object') return refuse(400);
      const result = await readKnowledge(operation, args, settings.allowed, run);
      reply(200, result);
    } catch (e) {
      refuse(e.code === 'validation_error' ? 400 : e.code === 'not_found' ? 403 : 503);
    } finally {
      pending--;
    }
  };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.platform !== 'darwin') throw Error();
    if (process.argv[2] === '--init') {
      const projects = process.argv.slice(3);
      const allowed = parseAllowlist(projects.join(','));
      if (!projects.length || projects.length > 200 || allowed.size !== projects.length)
        throw Error();
      writeFileSync(
        configFile,
        JSON.stringify({ token: randomBytes(32).toString('base64url'), projects, write: false }) +
          '\n',
        { mode: 0o600, flag: 'wx' },
      );
      console.log('Configuração de leitura criada. Token salvo somente no arquivo privado.');
    } else {
      if (process.argv[2] !== '--port' || Number(process.argv[3]) !== port) throw Error();
      config();
      const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, makeHandler());
      server.maxConnections = 12;
      server.on('error', () => {
        console.error('Porta da memória local indisponível.');
        process.exitCode = 1;
      });
      server.listen(port, '127.0.0.1', () =>
        console.log('Bordo · memória local disponível em 127.0.0.1:' + port),
      );
    }
  } catch {
    console.error('Confira o modo de execução e a configuração privada da memória.');
    process.exitCode = 1;
  }
}
