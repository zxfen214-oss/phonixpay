interface Props { html: string; css?: string; compact?: boolean }

/** Merchant content never shares an origin or execution context with the wallet. */
export function CheckoutDesignSandbox({ html, css = '', compact = false }: Props) {
  const document = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src 'none'; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><style>body{margin:0;padding:8px;font-family:Arial,sans-serif;overflow-wrap:anywhere}img{max-width:100%}${css}</style></head><body>${html}</body></html>`;
  return <iframe title="Checkout design preview" sandbox="" referrerPolicy="no-referrer" srcDoc={document} className={`w-full border-0 rounded-lg bg-transparent ${compact ? 'h-16' : 'h-60'}`} />;
}
