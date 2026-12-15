# PhonixPay

**PhonixPay** is a modern digital banking and financial technology platform designed to simplify payments, money transfers, and financial management. It provides a unified experience for managing digital transactions, accessing payment cards, and interacting with a connected financial ecosystem.

The platform features a collection of financial services, including:

- **Digital Payments:** Seamless transactions and money transfers.
- **Payment Cards:** Virtual and physical card experiences, including debit cards.
- **Regional Banking:** Support for multiple regions and financial ecosystems.
- **Transaction Management:** A centralized overview of money sent, received, and processed.
- **Financial Analytics:** Insights into transaction activity, platform statistics, and collected taxes.
- **Phonix Ecosystem:** Integration with the wider Phonix ecosystem and its connected services.

PhonixPay aims to deliver a streamlined, modern financial experience through an intuitive interface, accessible payment solutions, and a connected digital economy.

*Note: This description draws on the available PhonixPay project context; I couldn't retrieve the website's readable page content to verify every feature.*

## Development & deployment

- Frontend: Vite + React + TypeScript (Bun). Hosted on Vercel; see [docs/VERCEL_DEPLOYMENT.md](docs/VERCEL_DEPLOYMENT.md).
- Backend: existing Lovable Cloud (database, storage, Realtime, Edge Functions), unchanged.
- Local setup: `cp .env.example .env`, then `bun install` and `bun run dev`.
- Security follow-up: [docs/DISCORD_WEBHOOK_ROTATION.md](docs/DISCORD_WEBHOOK_ROTATION.md).
