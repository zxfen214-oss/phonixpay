import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, RefreshCw, Key, Code, CheckCircle, BookOpen } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const ApiDocs = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [checkouts, setCheckouts] = useState<Array<{ id: string; checkout_code: string; product_name: string; store_name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const baseUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/phonixpay-api`;

  useEffect(() => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (!storedUser) { navigate('/'); return; }
    const parsed = JSON.parse(storedUser);
    setUser(parsed);
    loadApiKey(parsed.profileId);
    loadCheckouts(parsed.profileId);
  }, []);

  const loadApiKey = async (profileId: string) => {
    const { data } = await supabase
      .from('profiles')
      .select('api_key')
      .eq('id', profileId)
      .single();
    setApiKey(data?.api_key || null);
    setLoading(false);
  };

  const loadCheckouts = async (profileId: string) => {
    const { data } = await supabase
      .from('checkouts')
      .select('id, checkout_code, product_name, store_name')
      .eq('profile_id', profileId)
      .order('created_at', { ascending: false });
    setCheckouts(data || []);
  };


  const generateApiKey = async () => {
    if (!user) return;
    setGenerating(true);
    try {
      const key = 'ppay_' + crypto.randomUUID().replace(/-/g, '');
      const { error } = await supabase
        .from('profiles')
        .update({ api_key: key })
        .eq('id', user.profileId);
      if (error) {
        console.error('API key generation error:', error);
        toast.error('Failed to generate API key: ' + error.message);
      } else {
        setApiKey(key);
        // Update localStorage too
        const stored = JSON.parse(localStorage.getItem('phoenixpay_user') || '{}');
        stored.api_key = key;
        localStorage.setItem('phoenixpay_user', JSON.stringify(stored));
        toast.success('API key generated!');
      }
    } catch (err: any) {
      console.error('API key error:', err);
      toast.error('Failed to generate API key');
    }
    setGenerating(false);
  };

  const copyToClipboard = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    toast.success('Copied to clipboard');
    setTimeout(() => setCopiedField(null), 2000);
  };

  const CodeBlock = ({ code, language = 'bash' }: { code: string; language?: string }) => (
    <div className="relative group">
      <pre className="bg-card/80 border border-border rounded-xl p-4 text-sm overflow-x-auto text-foreground font-mono">
        <code>{code}</code>
      </pre>
      <button
        onClick={() => copyToClipboard(code, code.slice(0, 20))}
        className="absolute top-2 right-2 p-1.5 rounded-lg bg-muted/80 opacity-0 group-hover:opacity-100 transition-opacity"
      >
        {copiedField === code.slice(0, 20) ? <CheckCircle className="w-4 h-4 text-primary" /> : <Copy className="w-4 h-4 text-muted-foreground" />}
      </button>
    </div>
  );

  const getFullIntegrationGuide = () => `# PhonixPay Payment Integration Guide

## API Base URL
${baseUrl}

## Authentication
All requests require an API key in the \`x-api-key\` header.
${apiKey ? `Your API Key: ${apiKey}` : 'Generate your API key at the PhonixPay dashboard.'}

## Endpoints

### 1. Create Payment (POST /create-payment)
Creates a new payment session and returns a payment URL to redirect the customer to.

Headers:
- x-api-key: ${apiKey || '<your_api_key>'}
- x-checkout-code: <your_checkout_code> (from your PhonixPay checkout)
- Content-Type: application/json

Optional Body:
{
  "amount": 29.99,
  "currency": "USD",
  "webhook_url": "https://yoursite.com/webhook",
  "metadata": { "order_id": "123" },
  "expires_in_minutes": 30
}

Response:
{
  "success": true,
  "payment": {
    "reference": "PAY-A1B2C3D4E5F6",
    "amount": 29.99,
    "currency": "USD",
    "status": "pending",
    "payment_url": "https://...",
    "expires_at": "2026-03-10T..."
  }
}

### 2. Verify Payment (GET /verify-payment?reference=PAY-XXXXX)
Check if a payment has been completed. Use this to confirm payment before granting access.

Headers:
- x-api-key: ${apiKey || '<your_api_key>'}

Response:
{
  "success": true,
  "payment": {
    "reference": "PAY-A1B2C3D4E5F6",
    "amount": 29.99,
    "status": "completed",
    "payer_name": "john_doe",
    "product_name": "Premium Plan",
    "store_name": "My Store",
    "completed_at": "2026-03-10T...",
    "metadata": { "order_id": "123" }
  }
}

Status values: "pending" | "completed" | "expired"

### 3. Get Receipt (GET /receipt?ref=PAY-XXXXX)  — No auth required
Fetch receipt data for a completed payment. This is a public endpoint that third-party sites can call from the browser to display a receipt after redirect.

Response:
{
  "success": true,
  "receipt": {
    "reference": "PAY-A1B2C3D4E5F6",
    "status": "completed",
    "amount": 29.99,
    "currency": "USD",
    "payer_name": "john_doe",
    "completed_at": "2026-03-10T...",
    "product_name": "Premium Plan",
    "store_name": "My Store",
    "store_logo_url": "https://...",
    "product_image_url": "https://..."
  }
}

### 4. Get Balance (GET /balance)
Returns your current PhonixPay balance.

Headers:
- x-api-key: ${apiKey || '<your_api_key>'}

### 5. List Payments (GET /payments?status=completed&limit=50)
List all API payments with optional status filter.

Headers:
- x-api-key: ${apiKey || '<your_api_key>'}

## Webhook Notifications
When a payment is completed, PhonixPay sends a POST request to your webhook_url with these headers:
- \`Content-Type: application/json\`
- \`X-PhonixPay-Signature: <HMAC-SHA256 signature>\`
- \`X-PhonixPay-Event: payment.completed\`

Payload:
{
  "event": "payment.completed",
  "payment": {
    "reference": "PAY-A1B2C3D4E5F6",
    "amount": 29.99,
    "currency": "USD",
    "payer_name": "john_doe",
    "status": "completed",
    "completed_at": "2026-03-10T...",
    "metadata": { "order_id": "123" }
  }
}

## Webhook Signature Verification
Every webhook includes an \`X-PhonixPay-Signature\` header — an HMAC-SHA256 hash of the raw JSON body, signed with your API key.

**Always verify this signature** to confirm the webhook is authentic:

\`\`\`javascript
const crypto = require('crypto');

function verifyWebhookSignature(rawBody, signature, apiKey) {
  const expected = crypto
    .createHmac('sha256', apiKey)
    .update(rawBody)
    .digest('hex');
  return crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expected)
  );
}
\`\`\`

## Complete Integration Flow (JavaScript)

\`\`\`javascript
// ====== STEP 1: Create a payment when user clicks "Pay" ======
const response = await fetch('${baseUrl}/create-payment', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-api-key': '${apiKey || '<your_api_key>'}',
    'x-checkout-code': '<your_checkout_code>',
  },
  body: JSON.stringify({
    webhook_url: 'https://yoursite.com/api/phonixpay-webhook',
    metadata: { user_id: 'your_user_id', plan: 'premium' },
  }),
});
const { payment } = await response.json();

// Save the reference to your database for later verification
await savePaymentReference(payment.reference, userId);

// ====== STEP 2: Redirect user to PhonixPay ======
window.location.href = payment.payment_url;

// ====== STEP 3: Handle redirect on your return page ======
// PhonixPay redirects back with rich query params:
// ?ref=PAY-XXX&status=completed&amount=29.99&currency=USD&product=Premium+Plan&store=My+Store&payer=john_doe&method=card
const params = new URLSearchParams(window.location.search);
const ref = params.get('ref');
const status = params.get('status');

if (status === 'completed' && ref) {
  // Option A: Use the URL params directly for instant receipt display
  const receipt = {
    reference: ref,
    amount: params.get('amount'),
    currency: params.get('currency'),
    product: params.get('product'),
    store: params.get('store'),
    payer: params.get('payer'),
    method: params.get('method'),
  };
  showReceipt(receipt); // Display receipt to user immediately

  // Option B: Fetch full receipt data from the API (no auth needed!)
  const receiptRes = await fetch('${baseUrl}/receipt?ref=' + ref);
  const receiptData = await receiptRes.json();
  if (receiptData.success) {
    showFullReceipt(receiptData.receipt);
  }

  // ✅ ALWAYS verify server-side before granting access
  const verify = await fetch(
    '${baseUrl}/server-verify',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': '${apiKey || '<your_api_key>'}',
      },
      body: JSON.stringify({ reference: ref }),
    }
  );
  const result = await verify.json();
  if (result.verified) {
    await activateSubscription(userId);
  }
}
\`\`\`

## Redirect Callback Parameters
When a payment completes, PhonixPay redirects the user back to your \`redirect_url\` with these query parameters:

| Parameter | Description | Example |
|-----------|-------------|---------|
| ref | Payment reference | PAY-A1B2C3D4 |
| status | Always "completed" | completed |
| amount | Payment amount | 29.99 |
| currency | Currency code | USD |
| product | Product name | Premium Plan |
| store | Store name | My Store |
| payer | Payer name/username | john_doe |
| method | Payment method used | card or phonixpay |

**Important:** URL params alone are NOT proof of payment — always call \`/server-verify\` or \`/receipt\` server-side before granting access.

## Webhook Handler Example (Node.js/Express)

\`\`\`javascript
const crypto = require('crypto');

app.post('/api/phonixpay-webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const rawBody = req.body.toString();
  const signature = req.headers['x-phonixpay-signature'];
  const YOUR_API_KEY = process.env.PHONIXPAY_API_KEY;
  
  // ✅ STEP 1: Verify the webhook signature
  const expected = crypto.createHmac('sha256', YOUR_API_KEY).update(rawBody).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return res.status(401).json({ error: 'Invalid signature' });
  }
  
  const { event, payment } = JSON.parse(rawBody);
  
  if (event === 'payment.completed') {
    const { reference, amount, payer_name, metadata } = payment;
    
    // ✅ STEP 2: Optionally double-check via verify-payment API
    const verify = await fetch(
      '${baseUrl}/verify-payment?reference=' + reference,
      { headers: { 'x-api-key': YOUR_API_KEY } }
    );
    const result = await verify.json();
    
    if (result.success && result.payment.status === 'completed') {
      // ✅ STEP 3: Activate the user's subscription/access
      await db.activateSubscription(metadata.user_id, metadata.plan);
    }
  }
  
  res.status(200).json({ received: true });
});
\`\`\`

## Integration Steps
1. Generate an API key from the PhonixPay dashboard
2. Create a checkout in PhonixPay to get a checkout_code
3. Use the create-payment endpoint to generate payment sessions
4. Redirect customers to the payment_url
5. Listen for webhook notifications OR poll verify-payment on your return page
6. **Verify the X-PhonixPay-Signature** on every webhook using your API key
7. Always verify payment server-side before granting access
8. Fulfill the order / activate subscription when status is "completed"
`;

  if (loading) return <div className="p-8 text-center text-muted-foreground">Loading...</div>;

  return (
    <div className="p-4 md:p-8">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Header */}
        <div className="flex items-center gap-4 animate-fade-in">
          <HapticButton variant="ghost" size="icon" onClick={() => navigate(-1)} className="rounded-full">
            <ArrowLeft className="w-5 h-5" />
          </HapticButton>
          <div>
            <h1 className="text-2xl font-bold text-foreground">API Documentation</h1>
            <p className="text-sm text-muted-foreground">Integrate PhonixPay payments into your website</p>
          </div>
        </div>

        {/* API Key Section */}
        <div className="glass-card rounded-2xl p-6 space-y-4 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
              <Key className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h2 className="font-semibold text-foreground">Your API Key</h2>
              <p className="text-sm text-muted-foreground">Use this key in the x-api-key header</p>
            </div>
          </div>

          {apiKey ? (
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-card/80 border border-border rounded-xl px-4 py-3 text-sm font-mono text-foreground break-all">
                {apiKey}
              </code>
              <HapticButton variant="outline" size="icon" onClick={() => copyToClipboard(apiKey, 'apikey')}>
                {copiedField === 'apikey' ? <CheckCircle className="w-4 h-4 text-primary" /> : <Copy className="w-4 h-4" />}
              </HapticButton>
              <HapticButton variant="outline" size="icon" onClick={generateApiKey} disabled={generating}>
                <RefreshCw className={`w-4 h-4 ${generating ? 'animate-spin' : ''}`} />
              </HapticButton>
            </div>
          ) : (
            <HapticButton onClick={generateApiKey} disabled={generating} className="w-full">
              {generating ? <RefreshCw className="w-4 h-4 animate-spin mr-2" /> : <Key className="w-4 h-4 mr-2" />}
              Generate API Key
            </HapticButton>
          )}
        </div>

        {/* Base URL */}
        <div className="glass-card rounded-2xl p-6 space-y-3 animate-fade-in-up" style={{ animationDelay: '0.15s' }}>
          <h2 className="font-semibold text-foreground flex items-center gap-2">
            <Code className="w-5 h-5 text-primary" /> Base URL
          </h2>
          <CodeBlock code={baseUrl} />
        </div>

        {/* Endpoints */}
        <div className="animate-fade-in-up" style={{ animationDelay: '0.2s' }}>
          <Tabs defaultValue="create" className="w-full">
            <TabsList className="w-full grid grid-cols-6 mb-4">
              <TabsTrigger value="create">Create</TabsTrigger>
              <TabsTrigger value="verify">Verify</TabsTrigger>
              <TabsTrigger value="server-verify">Server Verify</TabsTrigger>
              <TabsTrigger value="balance">Balance</TabsTrigger>
              <TabsTrigger value="list">List</TabsTrigger>
              <TabsTrigger value="roblox">Roblox</TabsTrigger>
            </TabsList>

            <TabsContent value="create" className="space-y-4">
              <div className="glass-card rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-1 rounded-md bg-primary/20 text-primary text-xs font-bold">POST</span>
                  <code className="text-sm font-mono text-foreground">/create-payment</code>
                </div>
                <p className="text-sm text-muted-foreground">Create a payment request. Returns a payment reference and URL.</p>
                <h3 className="text-sm font-semibold text-foreground">Headers</h3>
                <CodeBlock code={`x-api-key: your_api_key\nx-checkout-code: your_checkout_code\nContent-Type: application/json`} />
                <h3 className="text-sm font-semibold text-foreground">Body (optional overrides)</h3>
                <CodeBlock code={`{
  "amount": 29.99,
  "currency": "USD",
  "webhook_url": "https://yoursite.com/webhook",
  "metadata": { "order_id": "123" },
  "expires_in_minutes": 30
}`} language="json" />
                <h3 className="text-sm font-semibold text-foreground">Response</h3>
                <CodeBlock code={`{
  "success": true,
  "payment": {
    "reference": "PAY-A1B2C3D4E5F6",
    "amount": 29.99,
    "currency": "USD",
    "status": "pending",
    "payment_url": "https://...",
    "expires_at": "2026-03-10T..."
  }
}`} language="json" />
              </div>
            </TabsContent>

            <TabsContent value="verify" className="space-y-4">
              <div className="glass-card rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-1 rounded-md bg-primary/20 text-primary text-xs font-bold">GET</span>
                  <code className="text-sm font-mono text-foreground">/verify-payment?reference=PAY-XXXXX</code>
                </div>
                <p className="text-sm text-muted-foreground">
                  Verify that a user has paid. Use this on your return page or server-side to confirm payment before granting access to subscriptions, downloads, or services.
                </p>
                <h3 className="text-sm font-semibold text-foreground">Headers</h3>
                <CodeBlock code={`x-api-key: your_api_key`} />
                <h3 className="text-sm font-semibold text-foreground">Response</h3>
                <CodeBlock code={`{
  "success": true,
  "payment": {
    "reference": "PAY-A1B2C3D4E5F6",
    "amount": 29.99,
    "status": "completed",
    "payer_name": "john_doe",
    "product_name": "Premium Plan",
    "store_name": "My Store",
    "completed_at": "2026-03-10T...",
    "metadata": { "order_id": "123" }
  }
}`} language="json" />
                <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 space-y-2">
                  <h4 className="text-sm font-semibold text-foreground">💡 Usage Tip</h4>
                  <p className="text-xs text-muted-foreground">
                    After redirecting a user to PhonixPay, call this endpoint on your return page to check if payment is <code className="text-foreground">completed</code>. Only grant access when status is <code className="text-foreground">"completed"</code>. For extra security, always verify server-side in addition to webhooks.
                  </p>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="server-verify" className="space-y-4">
              <div className="glass-card rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-1 rounded-md bg-primary/20 text-primary text-xs font-bold">POST</span>
                  <code className="text-sm font-mono text-foreground">/server-verify</code>
                </div>
                <p className="text-sm text-muted-foreground">
                  <strong>Server-side verification.</strong> Call this from your backend when a user returns from PhonixPay checkout (with <code className="text-foreground">?ref=PAY-XXX</code> in the URL). Only grant access if <code className="text-foreground">verified: true</code>.
                </p>
                <h3 className="text-sm font-semibold text-foreground">Headers</h3>
                <CodeBlock code={`x-api-key: your_api_key\nContent-Type: application/json`} />
                <h3 className="text-sm font-semibold text-foreground">Body</h3>
                <CodeBlock code={`{ "reference": "PAY-A1B2C3D4E5F6" }`} language="json" />
                <h3 className="text-sm font-semibold text-foreground">Response</h3>
                <CodeBlock code={`{
  "success": true,
  "verified": true,
  "payment": {
    "reference": "PAY-A1B2C3D4E5F6",
    "amount": 29.99,
    "currency": "USD",
    "status": "completed",
    "payer_name": "john_doe",
    "product_name": "Premium Plan",
    "store_name": "My Store",
    "completed_at": "2026-03-10T...",
    "webhook_sent": true,
    "metadata": { "order_id": "123" }
  }
}`} language="json" />
                <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 space-y-2">
                  <h4 className="text-sm font-semibold text-foreground">💡 Usage — Node.js / Express</h4>
                  <CodeBlock code={`// On your return page or webhook handler
app.get('/payment-callback', async (req, res) => {
  const ref = req.query.ref;
  
  const verify = await fetch(
    '${baseUrl}/server-verify',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.PHONIXPAY_API_KEY,
      },
      body: JSON.stringify({ reference: ref }),
    }
  );
  const result = await verify.json();
  
  if (result.verified) {
    // ✅ Payment confirmed — grant access
    await grantAccess(result.payment.metadata.user_id);
    res.redirect('/dashboard?status=success');
  } else {
    // ❌ Not paid yet
    res.redirect('/pricing?error=payment_pending');
  }
});`} language="javascript" />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="balance" className="space-y-4">
              <div className="glass-card rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-1 rounded-md bg-primary/20 text-primary text-xs font-bold">GET</span>
                  <code className="text-sm font-mono text-foreground">/balance</code>
                </div>
                <p className="text-sm text-muted-foreground">Get your current PhonixPay balance.</p>
                <h3 className="text-sm font-semibold text-foreground">Headers</h3>
                <CodeBlock code={`x-api-key: your_api_key`} />
                <h3 className="text-sm font-semibold text-foreground">Response</h3>
                <CodeBlock code={`{
  "success": true,
  "balance": 15000000,
  "username": "merchant_name"
}`} language="json" />
              </div>
            </TabsContent>

            <TabsContent value="list" className="space-y-4">
              <div className="glass-card rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-1 rounded-md bg-primary/20 text-primary text-xs font-bold">GET</span>
                  <code className="text-sm font-mono text-foreground">/payments?status=completed&limit=50</code>
                </div>
                <p className="text-sm text-muted-foreground">List all your API payments with optional filters.</p>
                <h3 className="text-sm font-semibold text-foreground">Headers</h3>
                <CodeBlock code={`x-api-key: your_api_key`} />
                <h3 className="text-sm font-semibold text-foreground">Query Parameters</h3>
                <div className="text-sm text-muted-foreground space-y-1">
                  <p><code className="text-foreground">status</code> — Filter by status (pending, completed, expired)</p>
                  <p><code className="text-foreground">limit</code> — Max results (1-100, default 50)</p>
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>

        {/* Webhook Info */}
        <div className="glass-card rounded-2xl p-6 space-y-4 animate-fade-in-up" style={{ animationDelay: '0.25s' }}>
          <h2 className="font-semibold text-foreground flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-primary" /> Webhook Notifications
          </h2>
          <p className="text-sm text-muted-foreground">
            When a payment is completed, PhonixPay will send a POST request to your webhook URL with this payload:
          </p>
          <CodeBlock code={`{
  "event": "payment.completed",
  "payment": {
    "reference": "PAY-A1B2C3D4E5F6",
    "amount": 29.99,
    "currency": "USD",
    "payer_name": "john_doe",
    "status": "completed",
    "completed_at": "2026-03-10T...",
    "metadata": { "order_id": "123" }
  }
}`} language="json" />
        </div>

        {/* Copy-Paste Integration Guide */}
        <div className="glass-card rounded-2xl p-6 space-y-4 animate-fade-in-up" style={{ animationDelay: '0.28s' }}>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="font-semibold text-foreground flex items-center gap-2">
              <Copy className="w-5 h-5 text-primary" /> Copy & Paste Integration
            </h2>
            <div className="flex items-center gap-2 flex-wrap">
              <HapticButton
                variant="outline"
                size="sm"
                disabled={checkouts.length === 0}
                onClick={() => {
                  const first = checkouts[0];
                  if (!first) {
                    toast.error('No checkouts found. Create one first.');
                    return;
                  }
                  copyToClipboard(first.checkout_code, 'checkout-code');
                }}
              >
                {copiedField === 'checkout-code' ? <CheckCircle className="w-4 h-4 mr-2" /> : <Copy className="w-4 h-4 mr-2" />}
                {copiedField === 'checkout-code' ? 'Copied!' : 'Copy Checkout Code'}
              </HapticButton>
              <HapticButton
                variant="default"
                size="sm"
                onClick={() => copyToClipboard(getFullIntegrationGuide(), 'full-guide')}
              >
                {copiedField === 'full-guide' ? <CheckCircle className="w-4 h-4 mr-2" /> : <Copy className="w-4 h-4 mr-2" />}
                {copiedField === 'full-guide' ? 'Copied!' : 'Copy Full Guide'}
              </HapticButton>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Copy this entire integration guide and paste it into any AI assistant (ChatGPT, Claude, etc.) to have them integrate PhonixPay into your website automatically.
          </p>

          {checkouts.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">Your Checkout Codes</h3>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {checkouts.map((c) => (
                  <div key={c.id} className="flex items-center gap-2 bg-card/80 border border-border rounded-xl p-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">{c.product_name}</p>
                      <code className="text-xs font-mono text-muted-foreground break-all">{c.checkout_code}</code>
                    </div>
                    <HapticButton
                      variant="outline"
                      size="icon"
                      onClick={() => copyToClipboard(c.checkout_code, `cc-${c.id}`)}
                    >
                      {copiedField === `cc-${c.id}` ? <CheckCircle className="w-4 h-4 text-primary" /> : <Copy className="w-4 h-4" />}
                    </HapticButton>
                  </div>
                ))}
              </div>
            </div>
          )}

          <CodeBlock code={getFullIntegrationGuide()} language="markdown" />
        </div>


        {/* Drop-in HTML Snippet */}
        <div className="glass-card rounded-2xl p-6 space-y-4 animate-fade-in-up" style={{ animationDelay: '0.3s' }}>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-foreground flex items-center gap-2">
              <Code className="w-5 h-5 text-primary" /> Drop-in HTML Button
            </h2>
            <HapticButton
              variant="default"
              size="sm"
              onClick={() => copyToClipboard(`<!-- PhonixPay Buy Button — paste this anywhere in your HTML -->
<script>
(function(){
  const PHONIXPAY_API = '${baseUrl}';
  const API_KEY = '${apiKey || 'YOUR_API_KEY'}';
  const CHECKOUT_CODE = 'YOUR_CHECKOUT_CODE'; // from PhonixPay dashboard

  document.addEventListener('click', async function(e) {
    const btn = e.target.closest('[data-phonixpay-buy]');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Redirecting...';
    try {
      const res = await fetch(PHONIXPAY_API + '/create-payment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': API_KEY,
          'x-checkout-code': CHECKOUT_CODE,
        },
        body: JSON.stringify({
          webhook_url: btn.dataset.webhookUrl || undefined,
          metadata: btn.dataset.metadata ? JSON.parse(btn.dataset.metadata) : {},
        }),
      });
      const data = await res.json();
      if (data.success) {
        window.location.href = data.payment.payment_url;
      } else {
        alert('Payment error: ' + (data.error || 'Unknown error'));
        btn.disabled = false;
        btn.textContent = 'Buy Now';
      }
    } catch (err) {
      alert('Connection error. Please try again.');
      btn.disabled = false;
      btn.textContent = 'Buy Now';
    }
  });
})();
</script>

<!-- Place this button wherever you want a buy button -->
<button data-phonixpay-buy data-webhook-url="https://yoursite.com/webhook" data-metadata='{"plan":"premium"}' style="padding:12px 32px;background:#22c55e;color:#fff;border:none;border-radius:8px;font-size:16px;cursor:pointer;">
  Buy Now
</button>

<!-- On your return/callback page, add this to show receipt & verify -->
<script>
(function(){
  var p = new URLSearchParams(window.location.search);
  var ref = p.get('ref'), status = p.get('status');
  if (ref && status === 'completed') {
    var amount = p.get('amount') || '', currency = p.get('currency') || 'USD';
    var product = p.get('product') || 'Your purchase', payer = p.get('payer') || '';
    var method = p.get('method') || '';
    document.body.innerHTML = '<div style="text-align:center;padding:60px;font-family:sans-serif;max-width:500px;margin:0 auto;">'
      + '<h1 style="color:#22c55e;">✅ Payment Successful!</h1>'
      + '<div style="background:#f9fafb;border-radius:12px;padding:24px;margin:24px 0;text-align:left;">'
      + '<p><strong>Product:</strong> ' + product + '</p>'
      + (amount ? '<p><strong>Amount:</strong> $' + amount + ' ' + currency + '</p>' : '')
      + (payer ? '<p><strong>Paid by:</strong> ' + payer + '</p>' : '')
      + (method ? '<p><strong>Method:</strong> ' + method + '</p>' : '')
      + '<p><strong>Reference:</strong> <code>' + ref + '</code></p>'
      + '</div><p style="color:#666;">You now have access to your purchase.</p></div>';
  }
})();
</script>`, 'html-snippet')}
            >
              {copiedField === 'html-snippet' ? <CheckCircle className="w-4 h-4 mr-2" /> : <Copy className="w-4 h-4 mr-2" />}
              {copiedField === 'html-snippet' ? 'Copied!' : 'Copy Snippet'}
            </HapticButton>
          </div>
          <p className="text-sm text-muted-foreground">
            Copy and paste this HTML into any website. When a user clicks "Buy Now", they'll be redirected to PhonixPay checkout. After paying, they're sent back to your site with a success confirmation.
          </p>
          <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 space-y-2">
            <h4 className="text-sm font-semibold text-foreground">🔄 How it works</h4>
            <ol className="text-xs text-muted-foreground space-y-1 list-decimal list-inside">
              <li>User clicks <strong>Buy Now</strong> on your website</li>
              <li>They're redirected to PhonixPay's secure checkout page</li>
              <li>User pays with Card or PhonixPay balance</li>
              <li>PhonixPay sends a webhook to your server confirming payment</li>
              <li>User is redirected back to your website with <code className="text-foreground">?ref=PAY-XXX&status=completed</code></li>
              <li>Your site verifies the payment and grants access</li>
            </ol>
          </div>
          <CodeBlock code={`<!-- PhonixPay Buy Button — paste this anywhere in your HTML -->
<script>
(function(){
  const PHONIXPAY_API = '${baseUrl}';
  const API_KEY = '${apiKey || 'YOUR_API_KEY'}';
  const CHECKOUT_CODE = 'YOUR_CHECKOUT_CODE';

  document.addEventListener('click', async function(e) {
    const btn = e.target.closest('[data-phonixpay-buy]');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Redirecting...';
    try {
      const res = await fetch(PHONIXPAY_API + '/create-payment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': API_KEY,
          'x-checkout-code': CHECKOUT_CODE,
        },
        body: JSON.stringify({
          webhook_url: btn.dataset.webhookUrl || undefined,
          metadata: btn.dataset.metadata
            ? JSON.parse(btn.dataset.metadata) : {},
        }),
      });
      const data = await res.json();
      if (data.success) {
        window.location.href = data.payment.payment_url;
      } else {
        alert('Payment error: ' + (data.error || 'Unknown'));
        btn.disabled = false;
        btn.textContent = 'Buy Now';
      }
    } catch (err) {
      alert('Connection error. Try again.');
      btn.disabled = false;
      btn.textContent = 'Buy Now';
    }
  });
})();
<\/script>

<button data-phonixpay-buy
  data-webhook-url="https://yoursite.com/webhook"
  data-metadata='{"plan":"premium"}'
  style="padding:12px 32px;background:#22c55e;color:#fff;
         border:none;border-radius:8px;font-size:16px;cursor:pointer">
  Buy Now
</button>`} language="html" />
        </div>

        {/* Quick Start */}
        <div className="glass-card rounded-2xl p-6 space-y-4 animate-fade-in-up" style={{ animationDelay: '0.35s' }}>
          <h2 className="font-semibold text-foreground flex items-center gap-2">
            <Code className="w-5 h-5 text-primary" /> Quick Start (JavaScript)
          </h2>
          <CodeBlock code={`// 1. Create a payment
const response = await fetch('${baseUrl}/create-payment', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-api-key': '${apiKey || 'your_api_key'}',
    'x-checkout-code': 'your_checkout_code',
  },
  body: JSON.stringify({
    webhook_url: 'https://yoursite.com/webhook',
    metadata: { order_id: '123' },
  }),
});

const { payment } = await response.json();
console.log(payment.reference); // PAY-XXXXX

// 2. Redirect user to payment URL
window.location.href = payment.payment_url;

// 3. Verify payment (after webhook or polling)
const verify = await fetch(
  '${baseUrl}/verify-payment?reference=' + payment.reference,
  { headers: { 'x-api-key': '${apiKey || 'your_api_key'}' } }
);
const result = await verify.json();
console.log(result.payment.status); // "completed"
`} language="javascript" />
        </div>

        {/* Connect API — link user accounts to external sites */}
        <div className="glass-card rounded-2xl p-6 space-y-4 animate-fade-in-up" style={{ animationDelay: '0.4s' }}>
          <h2 className="font-semibold text-foreground flex items-center gap-2">
            <Code className="w-5 h-5 text-primary" /> Connect API — Link PhonixPay to Other Sites
          </h2>
          <p className="text-sm text-muted-foreground">
            The Connect API lets any external website link a user's PhonixPay account (OAuth-style). Once linked, that site can read the user's balance, charge them, or pay them out — all synced live with PhonixPay.
          </p>

          <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 space-y-2">
            <h4 className="text-sm font-semibold text-foreground">🔄 How the flow works</h4>
            <ol className="text-xs text-muted-foreground space-y-1 list-decimal list-inside">
              <li>Your site redirects the user to <code className="text-foreground">https://phonixpay.lovable.app/connect?app_name=YourStore&redirect_uri=https://yoursite.com/callback&scopes=read_balance,charge,credit</code></li>
              <li>User approves the requested permissions on PhonixPay.</li>
              <li>PhonixPay redirects back to <code className="text-foreground">redirect_uri</code> with <code className="text-foreground">?phonix_token=pxc_xxx&amp;phonix_username=name</code>.</li>
              <li>Store that token — use it as the <code className="text-foreground">x-connection-token</code> header on all Connect API calls.</li>
              <li>Users can revoke access anytime from Settings → Connected Apps.</li>
            </ol>
          </div>

          <h3 className="text-sm font-semibold pt-2">Endpoints</h3>
          <div className="space-y-2 text-xs">
            <div className="p-3 rounded-lg bg-muted/40"><span className="px-1.5 py-0.5 rounded bg-primary/20 text-primary font-bold mr-2">GET</span><code>/phonix-connect/me</code> — returns <code>{`{ user: { username, balance }, scopes }`}</code></div>
            <div className="p-3 rounded-lg bg-muted/40"><span className="px-1.5 py-0.5 rounded bg-destructive/20 text-destructive font-bold mr-2">POST</span><code>/phonix-connect/charge</code> — body <code>{`{ amount, merchant_username, description? }`}</code></div>
            <div className="p-3 rounded-lg bg-muted/40"><span className="px-1.5 py-0.5 rounded bg-success/20 text-success font-bold mr-2">POST</span><code>/phonix-connect/credit</code> — body <code>{`{ amount, merchant_username, description? }`}</code></div>
            <div className="p-3 rounded-lg bg-muted/40"><span className="px-1.5 py-0.5 rounded bg-muted-foreground/20 font-bold mr-2">POST</span><code>/phonix-connect/revoke</code> — user- or app-initiated revoke</div>
          </div>

          <h3 className="text-sm font-semibold pt-2">Example — full integration</h3>
          <CodeBlock language="javascript" code={`// ==============================================
// PhonixPay Connect — copy/paste into your site
// ==============================================
const PHONIX_CONNECT = '${import.meta.env.VITE_SUPABASE_URL}/functions/v1/phonix-connect';
const MERCHANT_USERNAME = 'your_phonixpay_username'; // funds go to/from this account

// --- 1. Send user to the consent screen ---
function connectPhonixPay() {
  const params = new URLSearchParams({
    app_name: 'MyAwesomeStore',
    app_url: window.location.origin,
    redirect_uri: window.location.origin + '/phonix-callback',
    scopes: 'read_balance,charge,credit',
  });
  window.location.href = 'https://phonixpay.lovable.app/connect?' + params;
}

// --- 2. On /phonix-callback: capture the token ---
const url = new URL(window.location.href);
const token = url.searchParams.get('phonix_token');
const username = url.searchParams.get('phonix_username');
if (token) {
  localStorage.setItem('phonix_token', token);
  localStorage.setItem('phonix_username', username);
}

// --- 3. Read balance ---
async function getBalance() {
  const res = await fetch(PHONIX_CONNECT + '/me', {
    headers: { 'x-connection-token': localStorage.getItem('phonix_token') },
  });
  return res.json(); // { user: { username, balance }, ... }
}

// --- 4. Charge the user (they buy something) ---
async function chargeUser(amount, description) {
  const res = await fetch(PHONIX_CONNECT + '/charge', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-connection-token': localStorage.getItem('phonix_token'),
    },
    body: JSON.stringify({ amount, merchant_username: MERCHANT_USERNAME, description }),
  });
  return res.json(); // { success, transaction_id, new_balance }
}

// --- 5. Pay the user (they sell / earn) ---
async function payUser(amount, description) {
  const res = await fetch(PHONIX_CONNECT + '/credit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-connection-token': localStorage.getItem('phonix_token'),
    },
    body: JSON.stringify({ amount, merchant_username: MERCHANT_USERNAME, description }),
  });
  return res.json();
}`} />

          <div className="bg-warning/5 border border-warning/20 rounded-xl p-4 space-y-1 text-xs">
            <p className="font-semibold text-foreground">🤖 Tutorial for other Lovable AI builders</p>
            <p className="text-muted-foreground">Paste this prompt into another Lovable project to add PhonixPay balance sync:</p>
          </div>
          <CodeBlock language="markdown" code={`Add "Login with PhonixPay" to my app so users can pay and get paid using their PhonixPay balance.

Integration:
- Consent URL:  https://phonixpay.lovable.app/connect
  Query params: app_name, app_url, redirect_uri, scopes (comma list of: read_balance, charge, credit)
- After approval, PhonixPay redirects to my redirect_uri with ?phonix_token=pxc_xxx&phonix_username=name
- API base:     ${import.meta.env.VITE_SUPABASE_URL}/functions/v1/phonix-connect
- Auth header:  x-connection-token: <phonix_token>

Endpoints:
- GET  /me       -> { user: { username, balance }, scopes }
- POST /charge   -> body { amount, merchant_username, description? }  (buy: deducts from user, credits merchant)
- POST /credit   -> body { amount, merchant_username, description? }  (payout: deducts merchant, credits user)
- POST /revoke   -> revoke this token

Build:
1. A "Connect PhonixPay" button that redirects to the consent URL.
2. A /phonix-callback route that reads the token from the query string and saves it (localStorage or DB).
3. UI to show the user's PhonixPay balance via /me.
4. Wire "Buy" buttons to /charge and "Cash out" buttons to /credit.
5. Handle errors: 401 = token revoked (re-connect), 400 = insufficient balance.

The merchant_username is the PhonixPay account that receives (charge) or sends (credit) the money — usually the store owner's PhonixPay username.`} />
        </div>

        {/* Bank Transfer API — receive external deposits into a checking account */}
        <div className="glass-card rounded-2xl p-6 space-y-4">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Code className="w-5 h-5 text-primary" /> Bank Transfer API — Receive External Deposits
          </h2>
          <p className="text-sm text-muted-foreground">
            Every user can create <strong>Checking Accounts</strong> from the Receive page. Each one comes with an Account Number, Routing Number, IBAN, and SWIFT code. Any external website can POST a deposit to those details and the funds land in the user's PhonixPay balance instantly — just like a real bank wire.
          </p>

          <div className="space-y-2 text-sm">
            <p className="font-semibold text-foreground">How your user connects it:</p>
            <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
              <li>Open <strong>Receive → Checking Accounts → New</strong> in PhonixPay.</li>
              <li>Copy the Account Number + Routing Number (or the IBAN).</li>
              <li>Paste them into your external site's "Add bank account / withdrawal method" screen.</li>
              <li>Your site calls the <code>/transfer</code> endpoint whenever the user withdraws.</li>
            </ol>
          </div>

          <div className="space-y-2 text-sm">
            <p className="font-semibold text-foreground">Endpoints (no auth header — the account+routing acts as the credential):</p>
            <div className="p-3 rounded-lg bg-muted/40"><span className="px-1.5 py-0.5 rounded bg-primary/20 text-primary font-bold mr-2">GET</span><code>/bank-transfer/lookup?account_number=...&routing_number=...</code> — verify an account exists</div>
            <div className="p-3 rounded-lg bg-muted/40"><span className="px-1.5 py-0.5 rounded bg-success/20 text-success font-bold mr-2">POST</span><code>/bank-transfer/transfer</code> — deposit funds</div>
          </div>

          <CodeBlock language="typescript" code={`const BANK_API = '${import.meta.env.VITE_SUPABASE_URL}/functions/v1/bank-transfer';

// 1) Verify the user's PhonixPay account before saving it
async function verifyAccount(accountNumber, routingNumber) {
  const res = await fetch(
    \`\${BANK_API}/lookup?account_number=\${accountNumber}&routing_number=\${routingNumber}\`
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data.account; // { holder_username, account_name, currency, ... }
}

// 2) Send money to that PhonixPay checking account
async function sendToPhonixPay({ accountNumber, routingNumber, amount, senderName, description, ref }) {
  const res = await fetch(\`\${BANK_API}/transfer\`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      account_number: accountNumber,
      routing_number: routingNumber,
      amount,
      sender_name: senderName,          // shown as the sender in PhonixPay history
      description,                      // e.g. "Withdrawal from MyStore"
      external_reference: ref,          // your internal transaction id
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data; // { transaction_id, new_balance, recipient }
}

// Alternate: use IBAN instead of account+routing
// body: { iban: 'PX...', amount, sender_name, ... }`} />

          <div className="text-sm space-y-2 p-4 rounded-xl bg-primary/5 border border-primary/20">
            <p className="font-semibold text-foreground">🤖 Tutorial prompt for other Lovable AI builders</p>
            <p className="text-muted-foreground">Paste this into another Lovable project to add "Send to PhonixPay" as a withdrawal method:</p>
          </div>
          <CodeBlock language="markdown" code={`Add "Withdraw to PhonixPay" as a payout method in my app.

How it works:
- PhonixPay users create a Checking Account in their PhonixPay app (Receive → Checking Accounts → New).
- They paste their Account Number + Routing Number (or IBAN) into my app's payout settings.
- When they withdraw, my app POSTs the amount to PhonixPay's Bank Transfer API and the funds are credited to their PhonixPay balance instantly.

API base: ${import.meta.env.VITE_SUPABASE_URL}/functions/v1/bank-transfer
No auth header required — the account + routing pair is the credential (like a real bank wire).

Endpoints:
- GET  /lookup?account_number=X&routing_number=Y   -> { account: { holder_username, account_name, currency } }
- GET  /lookup?iban=PX...                          -> same as above
- POST /transfer
    body { account_number, routing_number, amount, sender_name, description?, external_reference? }
    OR   { iban, amount, sender_name, description?, external_reference? }
    -> { transaction_id, new_balance, recipient }

Build:
1. In payout settings, add a "PhonixPay" option with two fields: Account Number and Routing Number (or one IBAN field).
2. On save, call /lookup and show the confirmed holder_username so the user knows it matched.
3. Store the account/routing (or IBAN) against the user in my DB.
4. On withdraw, POST /transfer with the withdrawal amount, my app name as sender_name, and my internal txn id as external_reference.
5. On success, mark the withdrawal as completed. On 404 the account was deleted — prompt user to re-add.

Deposits show up instantly in the recipient's PhonixPay balance and transaction history.`} />
        </div>

      </div>
    </div>
  );
};

export default ApiDocs;
