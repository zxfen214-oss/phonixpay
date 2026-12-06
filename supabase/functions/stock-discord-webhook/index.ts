import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const BUY_WEBHOOK = 'https://discord.com/api/webhooks/1259865517263552624/xhwS4lYJ431OzfTFcn4pyAb6Fab28bXImlwctcxewTTAQh2JIvSW0mefoReVJ6A_S9gj';
const SELL_WEBHOOK = 'https://discord.com/api/webhooks/1478651778185691176/oTeXF5BG5eRDl6cN15LPWRORyXdMmuCNaTXDP43Bwy4zzF2UXfJLwDwzvyLF3HZo6Mnp';

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { type, username, shares, companyName, price } = await req.json();

    const webhookUrl = type === 'buy' ? BUY_WEBHOOK : SELL_WEBHOOK;
    const message = type === 'buy'
      ? `${username} just bought ${shares} shares of ${companyName} for $${Number(price).toLocaleString()}.`
      : `${username} sold ${companyName}'s stock for $${Number(price).toLocaleString()}.`;

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: message }),
    });

    if (!res.ok) {
      const text = await res.text();
      console.error('Discord webhook failed:', text);
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Error:', error);
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'Unexpected error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
