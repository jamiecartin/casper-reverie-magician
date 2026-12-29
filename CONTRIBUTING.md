# Contributing

Bug reports and small fixes are welcome. For anything bigger, please open an issue first.

1. Get it running with "Work on it" in the [README](README.md).
2. Keep a pull request to one change, and say what changed and how you checked it.
3. Run `npm run typecheck`, `npm test` and, with the API running, `npm run smoke`.
4. For a database change, edit `apps/api/prisma/schema.prisma`, run `npm run db:migrate` and commit the migration it makes.

Three rules keep the project safe to share:

- Every query for a company's data filters by its `organization_id`. See [ADR 0002](docs/adr/0002-multi-tenancy.md).
- New packages need a permissive license, such as MIT, Apache 2.0, BSD or ISC. `npm run licenses` checks this.
- No secrets in the code or the database.
