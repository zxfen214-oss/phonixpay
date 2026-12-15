# Rotating the Discord webhooks (stock notifications)

## Problem
`supabase/functions/stock-discord-webhook/index.ts` contains two Discord webhook URLs
(`BUY_WEBHOOK`, `SELL_WEBHOOK`) in plain text. **This repository is public, so anyone can
read them and post to those channels.** Treat both as compromised and rotate them.
(Removing them from the code does not remove them from Git history; rotation is what fixes it.)

This was **not changed** in the frontend migration because it is a backend (Edge Function) change.

## Safe order (no downtime, no lost notifications)
1. **Create two new webhooks** in Discord (Channel -> Edit Channel -> Integrations -> Webhooks -> New Webhook),
   one per channel. Copy each URL. Do not paste them into chat, code or commits.
2. **Add them as backend secrets** in Lovable Cloud (Cloud -> Secrets), with these names:
   - `DISCORD_BUY_WEBHOOK_URL`
   - `DISCORD_SELL_WEBHOOK_URL`
3. **Update the function** to read the secrets, keeping behaviour identical:
   ```ts
   const BUY_WEBHOOK = Deno.env.get('DISCORD_BUY_WEBHOOK_URL');
   const SELL_WEBHOOK = Deno.env.get('DISCORD_SELL_WEBHOOK_URL');
   // inside the handler, after choosing webhookUrl:
   if (!webhookUrl) {
     console.error('Discord webhook secret not configured');
     return new Response(JSON.stringify({ success: true }), {
       headers: { ...corsHeaders, 'Content-Type': 'application/json' },
     });
   }
   ```
   (Returning `success: true` matches today's behaviour: the app never blocks a trade on a Discord failure.)
4. **Deploy the function** through Lovable Cloud and trigger a test buy and sell; confirm both messages arrive.
5. **Only then delete the old webhooks** in Discord. They stop working immediately.

## Notes
- Do this change in its own commit; it is separate from the Vercel migration.
- Do not log the webhook URLs.
- The same applies to any other secret you find in source: move it to a backend secret, then rotate it.
