import http from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleGuruProfileRequest,
  handleGuruQuotesRequest,
  handleGuruSearchRequest,
  handleHealthRequest,
  handleMarketFinancialsRequest,
  handleMarketLiveRequest,
  handleMarketNewsRequest,
  handleMarketSearchRequest,
  handlePortfolioCollectionRequest,
  handlePortfolioImportsRequest,
  handlePortfolioIngestRequest,
  handlePortfolioItemRequest,
  handleSecurityEnrichRequest,
  handleWorkspaceClaimGuestRequest,
  handleWorkspaceDeviceTokenRequest,
  handleWorkspaceSessionRequest,
  handleWorkspaceVersionRequest,
} from './apiHandlers.mjs';
import {
  resolveAuthContext,
  resolveWorkspaceRequestContext,
  resolveWorkspaceSessionContext,
  sendWorkspaceAccessError,
} from './workspaceAccess.mjs';
import { resolveClientKey } from './rateLimit.mjs';
import { readRawJsonBody, safeDecodePath } from './requestBody.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const distRoot = path.join(projectRoot, 'dist');
const shouldServeStatic = process.argv.includes('--static');
const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function sendJson(response, statusCode, payload, headers = {}) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  response.end(JSON.stringify(payload));
}

function getWorkspaceContextFromUrl(request, requestUrl, requiredRole) {
  return resolveWorkspaceRequestContext({
    headers: request.headers,
    query: {
      workspaceId: requestUrl.searchParams.get('workspaceId'),
    },
  }, { requiredRole });
}

async function serveStaticAsset(requestPath, response) {
  const decodedPath = safeDecodePath(requestPath.split('?')[0]);
  if (decodedPath == null || decodedPath.includes('\0')) {
    sendJson(response, 400, { error: 'Malformed request path.' });
    return;
  }

  if (!shouldServeStatic || !existsSync(distRoot)) {
    sendJson(response, 404, { error: 'Not found.' });
    return;
  }

  const sanitizedPath = path.normalize(decodedPath).replace(/^(\.\.[/\\])+/, '');
  let assetPath = path.join(distRoot, sanitizedPath === '/' ? 'index.html' : sanitizedPath);

  if (!assetPath.startsWith(distRoot)) {
    sendJson(response, 403, { error: 'Forbidden.' });
    return;
  }

  if (!existsSync(assetPath) || sanitizedPath === '/') {
    assetPath = path.join(distRoot, 'index.html');
  }

  try {
    const extension = path.extname(assetPath).toLowerCase();
    response.writeHead(200, {
      'Content-Type': CONTENT_TYPES[extension] ?? 'application/octet-stream',
    });
    createReadStream(assetPath).pipe(response);
  } catch {
    sendJson(response, 500, { error: 'Failed to serve asset.' });
  }
}

async function handleRequest(request, response) {
  const requestUrl = new URL(request.url ?? '/', `http://${request.headers.host ?? `${host}:${port}`}`);
  const sendApiJson = (statusCode, payload, headers) => sendJson(response, statusCode, payload, headers);
  const readBody = () => readRawJsonBody(request);
  const clientKey = resolveClientKey(request);

  if (requestUrl.pathname === '/api/health') {
    await handleHealthRequest({
      method: request.method,
      query: requestUrl.searchParams,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/market/live') {
    await handleMarketLiveRequest({
      method: request.method,
      query: requestUrl.searchParams,
      clientKey,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/market/search') {
    await handleMarketSearchRequest({
      method: request.method,
      query: requestUrl.searchParams,
      clientKey,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/gurus/search' || requestUrl.pathname === '/api/gurus/profile') {
    const handler = requestUrl.pathname.endsWith('/search') ? handleGuruSearchRequest : handleGuruProfileRequest;
    await handler({
      method: request.method,
      query: requestUrl.searchParams,
      clientKey,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/gurus/quotes') {
    await handleGuruQuotesRequest({
      method: request.method,
      query: requestUrl.searchParams,
      clientKey,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/market/financials') {
    await handleMarketFinancialsRequest({
      method: request.method,
      query: requestUrl.searchParams,
      clientKey,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/market/news') {
    await handleMarketNewsRequest({
      method: request.method,
      query: requestUrl.searchParams,
      clientKey,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/securities/enrich') {
    await handleSecurityEnrichRequest({
      method: request.method,
      readBody,
      clientKey,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/workspace/session') {
    await handleWorkspaceSessionRequest({
      method: request.method,
      workspaceSession: await resolveWorkspaceSessionContext({
        headers: request.headers,
        query: {
          workspaceId: requestUrl.searchParams.get('workspaceId'),
        },
      }),
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/workspace/claim-guest') {
    await handleWorkspaceClaimGuestRequest({
      method: request.method,
      authContext: await resolveAuthContext({
        headers: request.headers,
      }),
      readBody,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/workspace/device-token') {
    await handleWorkspaceDeviceTokenRequest({
      method: request.method,
      authContext: await resolveAuthContext({
        headers: request.headers,
      }),
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/portfolio/ingest') {
    await handlePortfolioIngestRequest({
      method: request.method,
      readBody,
      clientKey,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/portfolio') {
    // Mirrors api/portfolio/index.js's own query-param branch — see its comment for why a version
    // check rides the exact /api/portfolio route instead of its own path.
    const isVersionCheck = requestUrl.searchParams.has('version');
    const workspaceContext = await getWorkspaceContextFromUrl(
      request,
      requestUrl,
      isVersionCheck || request.method === 'GET' ? 'viewer' : 'editor',
    );

    if (!workspaceContext.ok) {
      sendWorkspaceAccessError(workspaceContext, sendApiJson);
      return;
    }

    if (isVersionCheck) {
      await handleWorkspaceVersionRequest({
        method: request.method,
        workspaceId: workspaceContext.workspaceId,
        sendJson: sendApiJson,
      });
      return;
    }

    await handlePortfolioCollectionRequest({
      method: request.method,
      workspaceId: workspaceContext.workspaceId,
      readBody,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname === '/api/portfolio/imports') {
    const workspaceContext = await getWorkspaceContextFromUrl(
      request,
      requestUrl,
      request.method === 'GET' ? 'viewer' : 'editor',
    );

    if (!workspaceContext.ok) {
      sendWorkspaceAccessError(workspaceContext, sendApiJson);
      return;
    }

    await handlePortfolioImportsRequest({
      method: request.method,
      workspaceId: workspaceContext.workspaceId,
      readBody,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname.startsWith('/api/portfolio/')) {
    const workspaceContext = await getWorkspaceContextFromUrl(
      request,
      requestUrl,
      request.method === 'GET' ? 'viewer' : 'editor',
    );
    const decodedId = safeDecodePath(requestUrl.pathname.replace('/api/portfolio/', ''));
    if (decodedId == null) {
      sendApiJson(400, { error: 'Malformed request path.' });
      return;
    }
    const portfolioId = decodedId.trim();

    if (!workspaceContext.ok) {
      sendWorkspaceAccessError(workspaceContext, sendApiJson);
      return;
    }

    await handlePortfolioItemRequest({
      method: request.method,
      workspaceId: workspaceContext.workspaceId,
      portfolioId,
      readBody,
      sendJson: sendApiJson,
    });
    return;
  }

  if (requestUrl.pathname.startsWith('/api/')) {
    sendApiJson(404, { error: 'API endpoint not found.', code: 'not-found' });
    return;
  }

  if (request.method === 'GET' || request.method === 'HEAD') {
    await serveStaticAsset(requestUrl.pathname, response);
    return;
  }

  sendJson(response, 405, { error: 'Method not allowed.' });
}

// One bad request must never take the process down.
const server = http.createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    console.error('[atomfolio-backend] request failed:', error);
    if (response.headersSent) {
      response.destroy();
      return;
    }
    sendJson(response, 500, { error: 'Internal server error.' });
  });
});

server.listen(port, host, () => {
  const mode = shouldServeStatic ? 'api+static' : 'api';
  console.log(`[atomfolio-backend] listening on http://${host}:${port} (${mode})`);
});
