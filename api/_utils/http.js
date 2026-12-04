import { parseJsonBody, readRawJsonBody, RequestError } from '../../server/requestBody.mjs';

export function sendJson(response, statusCode, payload, headers = {}) {
  for (const [name, value] of Object.entries(headers)) {
    response.setHeader(name, value);
  }
  response.status(statusCode).json(payload);
}

export async function readJsonBody(request) {
  let parsed;
  try {
    // Vercel parses the body lazily and throws from this getter when it is not valid JSON.
    parsed = request.body;
  } catch {
    throw new RequestError(400, 'Invalid JSON body.');
  }

  if (parsed && typeof parsed === 'object' && !Buffer.isBuffer(parsed)) {
    return parsed;
  }

  if (typeof parsed === 'string') {
    return parseJsonBody(parsed);
  }

  return readRawJsonBody(request);
}
