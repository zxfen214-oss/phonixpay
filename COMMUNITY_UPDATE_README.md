# PhonixPay community economy update

Extract into the existing restored-features project, replacing matching files. Back up the hosted database and review migration/16-community-economy-update.sql before applying it once in Supabase SQL Editor. This migration has not been tested against PostgreSQL in this session. Do not deploy if SQL reports an error. Stage with npx vercel --prod --skip-domain, test login, registration, card ordering, transfers, receipt lookup, loan terms, treasury authorization and account-type navigation, then promote the tested URL.

The opening 56.5 billion CRS is an economy statistic, not a credit to spendable reserves. The daily target is 375,000 with a 500,000 cap. USD indicator measures internal pressure, not an exchange rate. Existing loans retain their original terms. New loans have monthly milestones, no automatic debit. Password reset and admin historical balance restoration remain. API documentation uses placeholders.

Validation: changed TypeScript files passed syntax transpilation only. Full dependency build, database execution, and browser tests remain outstanding. No production changes were made.
