# Implementation Plan

One file per build step. Do them in order; each ends with a "Done when" check that should pass before starting the next. The product overview and data model are in [`../revised-plan.md`](../revised-plan.md).

| Step | File | Depends on |
|---|---|---|
| 0 | [Scaffold](00-scaffold.md) | — |
| 1 | [Employer auth](01-employer-auth.md) | 0 |
| 2 | [Employees](02-employees.md) | 1 |
| 3 | [Groups and wage terms](03-groups-and-wage-terms.md) | 2 |
| 4 | [Attendance](04-attendance.md) | 3 |
| 5 | [Payments](05-payments.md) | 4 |
| 6 | [Dashboard](06-dashboard.md) | 5 |
| 7 | [Notifications](07-notifications.md) | 5 |
| 8 | [Employee portal](08-employee-portal.md) | 5 |
| 9 | [Hardening and deploy](09-hardening-and-deploy.md) | all |

Conventions used in every step:

- API routes are under `/api/v1`. Every employer route is scoped to the logged-in employer; a row belonging to another employer returns 404.
- Each step adds its Alembic migration, pytest tests for the API, and regenerates the TypeScript client (`make gen-client`).
- Every user-facing string goes through `t()` and is added to both `en.json` and `bn.json` in the same step.
