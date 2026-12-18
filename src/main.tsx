import { createRoot } from "react-dom/client";
import "./index.css";
import { initTheme } from "./lib/theme";

// Apply the saved appearance before the first React render, including deep links.
initTheme();
const root = createRoot(document.getElementById("root")!);
function maintenance() {
  root.render(<main className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
    <section className="max-w-md text-center space-y-4">
      <h1 className="text-3xl font-bold">PhonixPay</h1>
      <h2 className="text-xl font-semibold">Scheduled maintenance</h2>
      <p className="text-muted-foreground">We are upgrading account security and payment infrastructure. Sign-in and transactions are temporarily unavailable.</p>
    </section>
  </main>);
}
const project = import.meta.env.VITE_SUPABASE_URL;
// Fail closed; do not accidentally connect the preview to the old Lovable Cloud project.
if (import.meta.env.VITE_ENABLE_RECOVERY_PREVIEW === "true"
    && project === "https://fmodxlwlybwqnptaizkg.supabase.co"
    && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) {
  import("./FreshPortal").then(({ default: Portal }) => root.render(<Portal />)).catch(() => root.render(<main className="min-h-screen flex items-center justify-center p-6 text-center"><section><p className="text-xl font-semibold">Unable to load PhonixPay</p><button className="mt-4 underline" onClick={() => window.location.reload()}>Try again</button></section></main>));
} else maintenance();
