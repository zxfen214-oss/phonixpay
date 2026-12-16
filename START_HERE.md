# PhonixPay restored features

The original UI and requested features are implemented in this source package.

Read `docs/FEATURE_RESTORATION.md` for the complete feature list, validation evidence and the exact activation sequence. Read `docs/RESTORED_INTEGRATIONS.md` for Roblox and connected-app setup.

**Status:** source complete and tested locally. Publishing to GitHub and applying the three Supabase migrations / three Edge functions still require owner approval. Neither action was performed. The active recovery preview has not been updated.

Use the existing independent Supabase project's configuration from `.env.example`; copy it to `.env.local` and insert its public publishable key. Install with `bun install --frozen-lockfile`, then run `bun run dev` or `bun run build`. All restored actions require the reviewed backend release before they work on the hosted project.

Apply only the three new migrations listed in the release notes after approval. The repository also contains historical migration/function files that must not be deployed wholesale into the independent recovery database.

Test source and isolated fixture runner are under `migration/tests/`. No local environment secrets, node_modules or Git credentials are included in this archive.

## Latest checkout release

Read [DEPLOY_THIS_UPDATE.md](DEPLOY_THIS_UPDATE.md) first. Do not rerun old migrations.
