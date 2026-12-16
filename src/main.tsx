import { createRoot } from "react-dom/client";
import "./index.css";

const root = createRoot(document.getElementById("root")!);
root.render(
  <main className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
    <section className="max-w-md text-center space-y-4">
      <h1 className="text-3xl font-bold">PhonixPay</h1>
      <h2 className="text-xl font-semibold">Scheduled maintenance</h2>
      <p className="text-muted-foreground">We are upgrading account security and payment infrastructure. Sign-in and transactions are temporarily unavailable.</p>
    </section>
  </main>
);
