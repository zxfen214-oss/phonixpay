# Current release: next-update-release

Use [DEPLOY_NEXT_UPDATE.md](DEPLOY_NEXT_UPDATE.md) for this release.

Apply `migration/next-update.sql` to the existing Supabase project, then run `migration/next-release-check.sql` and confirm all 29 checks are true. Build the `next-update-release` branch with Vercel and promote the reviewed deployment.

The MSB release guide is historical; its original benefit percentages have been superseded by this release. Do not rerun the historical MSB/admin/native migrations to install this update.
