# Security policy

Casper Reverie Magician stores customer personal data, so we take security reports seriously.

## Reporting a vulnerability

Please do **not** open a public issue. Use GitHub's private vulnerability reporting instead:
on the repository, go to **Security → Report a vulnerability**. Include steps to reproduce, the
affected version or commit, and the impact you expect.

This is a personal project, so there is no guaranteed response time.

## Supported versions

Until version 1.0, only the latest release and `main` receive security fixes.

## Deployment checklist

- Set strong, unique values for `JWT_SECRET`, `POSTGRES_PASSWORD` and `SEED_DEMO_PASSWORD`.
- Serve the console over HTTPS and set `COOKIE_SECURE=true`.
- Don't expose Postgres (port 5432) to the internet.
- Optionally revoke `UPDATE` and `DELETE` on `audit_logs` from the app's database role.
