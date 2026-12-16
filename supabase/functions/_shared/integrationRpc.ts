export class IntegrationError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

/** Server credentials never come from request headers or browser input. */
export async function serviceRpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const projectUrl = Deno.env.get('SUPABASE_URL');
  let serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const secretKeys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (secretKeys) {
    try {
      const parsed: unknown = JSON.parse(secretKeys);
      if (parsed && typeof parsed === 'object' && 'default' in parsed && typeof parsed.default === 'string') serviceKey = parsed.default;
    } catch { /* The legacy service key remains supported when JSON keys are absent. */ }
  }
  if (!projectUrl || !serviceKey) throw new IntegrationError('Integration service is not configured.', 503);
  const headers: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
  // Publishable/secret keys belong in apikey; legacy service-role JWTs also use Authorization.
  if (!serviceKey.startsWith('sb_secret_')) headers.Authorization = `Bearer ${serviceKey}`;
  let response: Response;
  try {
    response = await fetch(`${projectUrl}/rest/v1/rpc/${encodeURIComponent(name)}`, {
      method: 'POST', headers, body: JSON.stringify(args), signal: AbortSignal.timeout(10000),
    });
  } catch { throw new IntegrationError('Account service could not be reached.', 503); }
  let data: unknown;
  try { data = await response.json(); } catch { throw new IntegrationError('Account service returned an invalid response.', 502); }
  if (!response.ok) {
    const error = data as { code?: string; message?: string };
    if (error?.code === 'P0001') throw new IntegrationError(error.message || 'Request rejected.', 400);
    if (error?.code === '42501') throw new IntegrationError('Server authorization failed.', 403);
    if (error?.code === '22P02') throw new IntegrationError('Invalid request values.', 400);
    throw new IntegrationError('The request could not be completed.', 500);
  }
  return data;
}

export async function readObject(req: Request): Promise<Record<string, unknown>> {
  const declaredLength = Number(req.headers.get('content-length') || 0);
  if (declaredLength > 16384) throw new IntegrationError('Request is too large.', 413);
  if (!req.body) throw new IntegrationError('JSON request body required.');
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16384) { await reader.cancel(); throw new IntegrationError('Request is too large.', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let data: unknown;
  try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new IntegrationError('Invalid JSON request.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new IntegrationError('JSON object required.');
  return data as Record<string, unknown>;
}

export function textField(value: unknown, max: number, name: string): string {
  if (typeof value !== 'string' || !value || value.length > max) throw new IntegrationError(`Invalid ${name}.`);
  return value;
}

export async function constantTimeEqual(left: string, right: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(left)),
    crypto.subtle.digest('SHA-256', encoder.encode(right)),
  ]);
  const x = new Uint8Array(a); const y = new Uint8Array(b);
  let difference = 0;
  for (let index = 0; index < x.length; index++) difference |= x[index] ^ y[index];
  return difference === 0;
}
