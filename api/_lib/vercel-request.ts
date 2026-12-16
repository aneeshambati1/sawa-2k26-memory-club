/**
 * Adapts Vercel's Node IncomingMessage to the Fetch API used by the route handlers.
 * Read the Node stream with async iteration before constructing Request; Readable.toWeb(req)
 * can stall on wrapped request streams in some Node/serverless runtimes.
 */
export async function createVercelRequest(req: any): Promise<Request> {
  const rawHeaders = req.headers || {};
  const headers = new Headers();
  const hopByHop = new Set([
    "connection", "content-length", "host", "keep-alive", "proxy-connection",
    "te", "trailer", "transfer-encoding", "upgrade", "expect",
  ]);
  for (const [key, raw] of Object.entries(rawHeaders)) {
    if (raw === undefined || hopByHop.has(key.toLowerCase())) continue;
    headers.set(key, Array.isArray(raw) ? raw.join(", ") : String(raw));
  }

  const method = String(req.method || "POST").toUpperCase();
  let body: Buffer | undefined;
  if (method !== "GET" && method !== "HEAD") {
    const chunks: Buffer[] = [];
    for await (const chunk of req as AsyncIterable<unknown>) {
      if (Buffer.isBuffer(chunk)) chunks.push(chunk);
      else if (typeof chunk === "string") chunks.push(Buffer.from(chunk));
      else if (chunk instanceof Uint8Array) chunks.push(Buffer.from(chunk));
      else if (chunk instanceof ArrayBuffer) chunks.push(Buffer.from(chunk));
      else throw new Error("Unsupported incoming request body chunk.");
    }
    if (chunks.length) body = Buffer.concat(chunks);
  }

  const hostValue = rawHeaders.host;
  const host = Array.isArray(hostValue) ? hostValue[0] : (hostValue || "localhost");
  const url = new URL(req.url || "/", "https://" + String(host));
  return new Request(url, {
    method,
    headers,
    body: body as unknown as BodyInit | undefined,
  });
}

export async function sendVercelResponse(res: any, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}

export function sendVercelError(
  res: any,
  route: string,
  error: unknown,
  fallback: string,
): void {
  const detail = error instanceof Error ? error.message : String(error);
  console.error("[UNVI API] " + route + " failed:", detail);
  res.statusCode = 500;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ error: fallback }));
}
