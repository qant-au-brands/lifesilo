import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {type Action, ActionError, RecordError} from '@lifesilo/core';
import type {HouseholdStore} from './store.ts';

const MAX_BODY = 5 * 1024 * 1024;

export interface AppOptions {
  store: HouseholdStore;
  /** The built interface. Requests that are not for the API are served from here. */
  uiDist: string;
  /** In development, Vite's middleware serves the interface instead. */
  middleware?: (req: http.IncomingMessage, res: http.ServerResponse, next: () => void) => void;
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers});
  res.end(JSON.stringify(body));
}

/**
 * Reads a JSON request body. Only application/json is accepted: a page on another site cannot
 * send that to this server without a preflight request, which the server never answers.
 */
async function readJson(req: http.IncomingMessage): Promise<unknown> {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
    throw new HttpError(415, 'send the body as application/json');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'the body is larger than 5 MB');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'the body is not valid JSON');
  }
}

async function api(store: HouseholdStore, req: http.IncomingMessage, url: URL, res: http.ServerResponse): Promise<void> {
  const route = `${req.method} ${url.pathname}`;
  switch (route) {
    case 'GET /api/health':
      return sendJson(res, 200, {ok: true});
    case 'GET /api/state':
      return sendJson(res, 200, {state: store.current(), today: store.date()});
    case 'POST /api/actions': {
      const action = (await readJson(req)) as Action;
      return sendJson(res, 200, {state: await store.apply(action), today: store.date()});
    }
    case 'GET /api/export':
      return sendJson(res, 200, store.current(), {
        'content-disposition': `attachment; filename="lifesilo-${store.date()}.json"`,
      });
    case 'POST /api/import':
      return sendJson(res, 200, {state: await store.replace(await readJson(req)), today: store.date()});
    default:
      throw new HttpError(404, `no route ${route}`);
  }
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

async function serveStatic(uiDist: string, url: URL, res: http.ServerResponse): Promise<void> {
  const relative = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  let file = path.join(uiDist, relative);
  if (!file.startsWith(uiDist)) throw new HttpError(403, 'forbidden');
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) file = path.join(uiDist, 'index.html');
  if (!(await stat(file).catch(() => null))) {
    res.writeHead(500, {'content-type': 'text/plain; charset=utf-8'});
    res.end('The interface is not built. Run `npm start`, or `npm run dev` while developing.');
    return;
  }
  res.writeHead(200, {'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream'});
  createReadStream(file).pipe(res);
}

export function createApp({store, uiDist, middleware}: AppOptions): http.Server {
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const handle = url.pathname.startsWith('/api/')
      ? api(store, req, url, res)
      : middleware
        ? new Promise<void>(resolve => middleware(req, res, () => resolve()))
        : serveStatic(uiDist, url, res);
    handle.catch(error => {
      if (res.headersSent) return;
      if (error instanceof HttpError) return sendJson(res, error.status, {error: error.message});
      if (error instanceof ActionError) return sendJson(res, 400, {error: error.message});
      if (error instanceof RecordError) return sendJson(res, 400, {error: error.message, problems: error.problems});
      console.error(error);
      sendJson(res, 500, {error: String(error?.message ?? error)});
    });
  });
}
