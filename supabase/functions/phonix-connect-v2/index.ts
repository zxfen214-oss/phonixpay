import { IntegrationError, readObject, serviceRpc, textField } from '../_shared/integrationRpc.ts';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-connection-token',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });

/** PKCE authorization-code exchange and explicitly consented read-only account access. */
export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  try {
    const url = new URL(req.url);
    const path = url.pathname.split('/').filter(Boolean).pop();
    if (path === 'token' && req.method === 'POST') {
      const body = await readObject(req);
      if (body.grant_type !== 'authorization_code') throw new IntegrationError('Unsupported grant type.');
      const clientId = textField(body.client_id, 36, 'client ID');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) throw new IntegrationError('Invalid client ID.');
      return json(await serviceRpc('phonix_connection_exchange', {
        p_code: textField(body.code, 68, 'authorization code'),
        p_client: clientId,
        p_redirect_uri: textField(body.redirect_uri, 2048, 'callback URL'),
        p_verifier: textField(body.code_verifier, 128, 'PKCE verifier'),
      }));
    }
    if ((path === 'me' && req.method === 'GET') || (path === 'revoke' && req.method === 'POST')) {
      const authorization = req.headers.get('authorization') || '';
      const token = /^Bearer /i.test(authorization) ? authorization.slice(7) : req.headers.get('x-connection-token');
      if (!token || !/^pxc_v2_[0-9a-f]{64}$/.test(token)) return json({ error: 'Valid connection token required.' }, 401);
      return json(await serviceRpc('phonix_connection_token_action', { p_token: token, p_action: path }));
    }
    return json({ error: 'Unknown endpoint. Use token, me, or revoke.' }, 404);
  } catch (error) {
    return json({ error: error instanceof IntegrationError ? error.message : 'The request could not be completed.' }, error instanceof IntegrationError ? error.status : 500);
  }
}

Deno.serve(handler);
