import { constantTimeEqual, IntegrationError, readObject, serviceRpc, textField } from '../_shared/integrationRpc.ts';

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

function robloxId(value: unknown): string {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new IntegrationError('Invalid Roblox user ID.');
  const raw = String(value ?? '');
  if (!/^[1-9]\d{0,18}$/.test(raw) || BigInt(raw) > 9223372036854775807n) throw new IntegrationError('Invalid Roblox user ID.');
  return raw;
}

/** Only the server running the user's Roblox game may attest Player.UserId. */
export async function handler(req: Request): Promise<Response> {
  try {
    const configured = Deno.env.get('ROBLOX_API_KEY');
    if (!configured || configured.length < 32) return json({ error: 'The Roblox game connection has not been configured.' }, 503);
    const key = req.headers.get('x-roblox-key');
    if (!key || key.length > 1024 || !await constantTimeEqual(key, configured)) return json({ error: 'Unauthorized' }, 401);
    const url = new URL(req.url);
    const path = url.pathname.split('/').filter(Boolean).pop();
    if (path === 'link' && req.method === 'POST') {
      const body = await readObject(req);
      const data = await serviceRpc('phonix_roblox_link_consume', {
        p_code: textField(body.code, 32, 'link code'),
        p_roblox_id: robloxId(body.robloxUserId),
        p_username: textField(body.robloxUsername, 100, 'Roblox username'),
      });
      return json({ success: true, ...data as Record<string, unknown> });
    }
    if (path === 'balance' && req.method === 'GET') {
      const data = await serviceRpc('phonix_roblox_account', { p_roblox_id: robloxId(url.searchParams.get('robloxUserId')) });
      return json({ success: true, ...data as Record<string, unknown> });
    }
    return json({ error: 'Unknown endpoint. This bridge supports verified account linking and balance lookup.' }, 404);
  } catch (error) {
    return json({ error: error instanceof IntegrationError ? error.message : 'The request could not be completed.' }, error instanceof IntegrationError ? error.status : 500);
  }
}

Deno.serve(handler);
