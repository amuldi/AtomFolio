// Request-body reading shared by the local server and the serverless functions.
export const MAX_BODY_SIZE = 8 * 1024 * 1024;

// A mistake in the request itself. Kept separate from provider `statusCode`s so only these are
// echoed back to the client in place of a 500.
export class RequestError extends Error {
  constructor(requestStatus, message) {
    super(message);
    this.name = 'RequestError';
    this.requestStatus = requestStatus;
  }
}

export function requestErrorStatus(error) {
  return error?.requestStatus ?? 500;
}

export function parseJsonBody(body) {
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    throw new RequestError(400, 'Invalid JSON body.');
  }
}

export function readRawJsonBody(request, maxSize = MAX_BODY_SIZE) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    request.on('data', (chunk) => {
      if (size > maxSize) {
        return; // Drain and discard, so the 413 can still reach the client.
      }
      size += chunk.length;
      if (size > maxSize) {
        chunks.length = 0;
        reject(new RequestError(413, 'Request body too large.'));
        return;
      }
      chunks.push(Buffer.from(chunk));
    });

    request.on('end', () => {
      if (size > maxSize) {
        return;
      }
      try {
        resolve(parseJsonBody(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        reject(error);
      }
    });

    request.on('error', reject);
  });
}

// decodeURIComponent throws on input such as "%E0%A4%A"; a request path must never throw.
export function safeDecodePath(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
