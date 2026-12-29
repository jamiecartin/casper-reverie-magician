# ADR 0002: Multi-tenant from day one

Date: 2026-12-19 · Status: accepted

## Context

The project should be usable both by one company self-hosting it and by someone offering it as a
hosted service to many companies. Adding tenancy to a live schema later is expensive and risky, so
it goes in before any data exists.

## Decision

- An `organizations` table is the tenant. Every tenant-owned table has a required
  `organization_id`. The only exceptions are join tables that inherit it through both parents
  (`agent_skills`), and `audit_logs`, where it is nullable for platform-level events.
- Names that people choose are unique **per organization**: skills, queues, categories, and
  contact emails.
- **Agent email is globally unique.** Each agent belongs to one organization, so signing in needs
  only email and password. Supporting one person in several organizations is a later change.
- **Case numbers are counted per organization** (`organizations.case_counter`, incremented by a
  trigger). One tenant's numbers reveal nothing about another's volume.
- The login token carries the organization id (`org`). Every API query for tenant data must filter
  by it, so code can never read another organization's records by guessing an id.

## Later hardening

- Postgres row-level security keyed on a per-request `app.organization_id` setting, as a second
  line of defense behind the application filters.
- Isolation tests: the seed creates a second organization ("Northwind Help Desk") so each feature
  can prove it never returns another tenant's data.
