# MNM ERP — End-to-End Solution Blueprint (Next.js + NestJS + PostgreSQL)

**Dokumen:** Solution Blueprint R1.0  
**Status:** Architecture baseline untuk review bisnis dan teknis  
**Target repository:** `iwanhe/mnm-poc`  
**Branch:** `docs/mnm-nextjs-nestjs-postgresql-blueprint-r1`  
**Tanggal:** 2026-12-26

> Dokumen ini mendefinisikan target arsitektur dan proses bisnis modernisasi MBMS/MNM dari Oracle APEX/Oracle Database menuju Next.js, NestJS, dan PostgreSQL. Ini adalah blueprint, bukan klaim bahwa seluruh modul target sudah diimplementasikan. POC Oracle yang ada tetap dipertahankan sebagai referensi perilaku bisnis dan regression baseline.

## 1. Executive summary

Bangun **Modular Monolith** dengan domain boundaries yang jelas, REST API, satu PostgreSQL database, dan satu deployment unit backend pada tahap awal. Pendekatan ini menjaga konsistensi transaksi lintas Procurement, Inventory, Production, Project, dan Finance tanpa kompleksitas operasional microservices.

### 1.1 Baseline bisnis

| Area | Baseline |
|---|---|
| Entitas legal | 1 legal entity pada fase awal; desain siap ekspansi |
| Business unit | 3 BU: Printing, Engineering, Lem (diubah dari 2 BU, 26 Desember 2026) |
| Accounting book | 1 company-wide book |
| Warehouse | Terpisah per BU |
| Industri/proses | Printing mass production & make-to-order; engineering fabrication, installation, maintenance |
| Costing | Standard costing dan actual costing |
| Finance | Core GL, AP, AR, Cash |
| Pengguna | Target 20–50 concurrent users |
| Akses | Desktop-first |
| Data POC | Dummy data saja; jangan masukkan data riil ke sandbox |

### 1.2 Prinsip arsitektur

1. Modular monolith terlebih dahulu; pisahkan service hanya jika ada kebutuhan skala, deployment, atau ownership yang terukur.
2. API adalah boundary resmi antara frontend dan backend.
3. Domain business rules berada di NestJS application/domain layer dan diperkuat constraint database.
4. Semua transaksi memiliki organization/BU context, authorization, audit, dan transaction boundary.
5. Inventory menggunakan immutable ledger; tidak boleh negative stock.
6. Finance menggunakan double-entry accounting; jurnal posted tidak diedit atau dihapus.
7. Approval memakai maker-checker, limit, delegation, history, dan state transition eksplisit.
8. Security deny-by-default: RBAC + resource/BU authorization + PostgreSQL RLS.
9. Gunakan idempotency, locking, dan outbox untuk mencegah duplikasi serta race condition.
10. POC Oracle tetap menjadi sumber pembanding fungsional selama fase modernisasi.

## 2. Scope dan batasan

### 2.1 In-scope

- Shared core: organization, business unit, user/role, master data, document numbering, approval, audit, attachments.
- Sales: customer inquiry, quotation, sales order, contract reference.
- Printing: estimate/HPP, job order, BOM, routing, planning, material consumption, production, QC, rework, actual job costing.
- Engineering: project, contract, WBS, BOQ, budget, procurement commitment, fabrication, installation, maintenance, progress certification, retention, EAC.
- Procurement: PR, RFQ/vendor quotation, PO, receipt, supplier invoice matching.
- Inventory: warehouse, stock ledger, reservation, receipt, issue, return, transfer, adjustment, valuation.
- Finance: COA, GL, AP, AR, cash/bank, subledger integration, financial statements.
- Workflow, reporting, administration, integration, operational monitoring.

### 2.2 Deferred / future scope

Fixed assets, native budgeting, payroll/HR, advanced CRM, direct banking connectivity, tax engine, enterprise BI/data warehouse, and advanced APS/MRP optimization. Accounting integration points must nevertheless be designed from the beginning.

## 3. End-to-end business process architecture

### 3.1 Enterprise value chain

```mermaid
flowchart LR
  A[Customer Inquiry] --> B{Business Type}
  B -->|Printing| P[Printing Estimate & Quotation]
  B -->|Engineering| E[Technical Estimate & Quotation]
  P --> S[Sales Order / Job Order]
  E --> C[Contract & Project]
  S --> PR[Production Planning]
  C --> W[WBS / BOQ / Budget]
  PR --> Q[Procurement & Inventory]
  W --> Q
  Q --> M[Material / Fabrication / Production]
  M --> D[Delivery / Installation / Handover]
  D --> F[Billing & Finance]
  F --> G[GL, AR/AP, Cash, Costing]
  G --> R[Management Reporting]
```

Shared capabilities used across the value chain: Master Data, Document Numbering, Approval Engine, Inventory Ledger, Finance Posting, Audit Trail, Attachments, Notifications, and Reporting.

### 3.2 Printing — make-to-stock / make-to-order

1. Customer inquiry and product specification.
2. Estimate: substrate, dimensions, colors, imposition, machine/routing, make-ready, waste allowance, finishing, labor, overhead, and margin.
3. Quotation approval and customer acceptance.
4. Sales Order and Job Order creation.
5. Job Order review and approval; approved specification and estimate become controlled baseline.
6. PPC/MRP: BOM explosion, capacity and material availability, reservation, shortage identification.
7. Purchase requisition for shortage items; procurement follows P2P.
8. Material issue against approved job; issue cost is derived from inventory valuation policy.
9. Production reporting: produced quantity, reject, waste, rework, machine/labor usage.
10. QC inspection and release; nonconformance routes to rework or scrap.
11. Finished goods receipt and delivery.
12. Actual job costing: material, labor, machine, subcontract, overhead, reject/rework.
13. Customer invoice, AR, cash receipt, COGS and profitability analysis.
14. Job closure after reconciliation and required approvals.

Key controls: no production before JO approval; no issue beyond available/reserved stock; actual consumption traceable to job; estimate baseline retained; variance explained; QC release required before delivery.

### 3.3 Engineering — project / fabrication / installation

1. Inquiry, site survey, technical review, and solution estimation.
2. Quotation, commercial approval, contract, scope, milestones, and retention terms.
3. Project creation with WBS, BOQ, baseline budget, schedule, responsibility, and cost codes.
4. Design and engineering release; BOM/drawing revision control.
5. Procurement plan and material reservation.
6. Fabrication work orders, material issue, labor/machine/subcontract capture, QC.
7. Site installation, timesheet/service report, progress evidence, and testing.
8. Commissioning, punch list, handover/BAST, and customer acceptance.
9. Progress certification and billing by milestone/approved progress; retention tracked separately.
10. Project actual cost, committed cost, estimate-to-complete (ETC), estimate-at-completion (EAC), margin forecast.
11. Close project after commercial, operational, and financial reconciliation.

Key controls: WBS budget baseline versioning; budget availability considers actual + committed; overruns require authorized change/budget revision; progress claims require evidence and certification; retention release follows contract terms.

### 3.4 Procure-to-pay (P2P)

```mermaid
flowchart TD
  A[Purchase Requisition] --> B[Budget & Policy Validation]
  B --> C[PR Approval]
  C --> D[RFQ / Vendor Quotation]
  D --> E[Purchase Order]
  E --> F[PO Approval]
  F --> G[Goods Receipt]
  G --> H[QC / Acceptance]
  H --> I[Supplier Invoice]
  I --> J[3-way Match: PO, GR, Invoice]
  J --> K[AP Liability]
  K --> L[Payment]
  L --> M[GL Posting & Reconciliation]
```

PR commitments must be visible to budget control. PO changes after approval require amendment/reapproval. Receipt quantity and quality tolerances are configurable. Invoice exceptions route to authorized resolution; never silently override a mismatch.

### 3.5 Inventory lifecycle

Supported transaction types: opening balance, purchase receipt, production receipt, project receipt, reservation, issue, return, warehouse transfer, adjustment in/out, and reversal.

- Stock on hand, reserved, available, in-transit, and QC-hold are separately represented.
- Posting writes immutable stock ledger entries and updates/derives balances atomically.
- Negative stock is prohibited at database/business transaction boundary.
- Posted transactions are corrected by reversal + replacement, never by destructive edit/delete.
- Concurrency uses row/advisory locks or serializable/appropriately isolated transactions, plus idempotency.
- Valuation policy (e.g., moving weighted average or FIFO) must be formally selected before production rollout; cost layers and accounting impact must be tested.

### 3.6 Record-to-report (R2R)

Operational subledgers generate balanced journals through controlled posting rules:
- AR invoice/receipt and revenue/receivable/cash.
- AP invoice/payment and expense/inventory/payable/cash.
- Inventory receipt, issue, transfer, adjustment, WIP and COGS.
- Printing production WIP, finished goods, reject/rework, COGS.
- Engineering project cost, WIP/contract asset or applicable revenue recognition, retention and billing.
- Manual journals with approval, period control, and supporting documents.

One accounting book is shared across the company. BU, project, cost center, account, and other reporting dimensions are carried on journal lines. Period close includes subledger reconciliation, trial balance, accruals, FX/tax extension points, and close checklist.

## 4. Target application architecture

```mermaid
flowchart TB
  U[Desktop Browser] --> NX[Next.js App Router]
  NX -->|HTTPS REST / OpenAPI| API[NestJS Modular Monolith]
  API --> AUTH[Auth / RBAC / ABAC]
  API --> DOM[Domain Modules]
  DOM --> DB[(PostgreSQL)]
  API --> REDIS[(Redis / BullMQ optional)]
  API --> OBJ[Private Object Storage]
  API --> OUT[Transactional Outbox]
  OUT --> WORKER[Background Workers]
  WORKER --> MAIL[Email / Notification]
  WORKER --> EXT[External Integrations]
  DB --> OBS[Backup / Metrics / Logs]
```

### 4.1 Frontend

- Next.js App Router + React + TypeScript.
- MUI component system aligned to the existing KCSI dashboard template as a visual/reference baseline, subject to repository license and permission review.
- Server-side session handling; protect layouts and server actions/routes.
- Shared API client generated or validated against OpenAPI contracts.
- Feature-oriented module pages; route/menu registry controls navigation visibility only.
- Backend remains authoritative for authorization.
- Desktop-first responsive behavior, accessible forms, keyboard navigation, clear validation and transaction status.

Suggested frontend areas:
- `app/(auth)/login`
- `app/(workspace)/dashboard`
- `app/(workspace)/sales`
- `app/(workspace)/printing`
- `app/(workspace)/engineering`
- `app/(workspace)/procurement`
- `app/(workspace)/inventory`
- `app/(workspace)/finance`
- `app/(workspace)/approvals`
- `app/(workspace)/reports`
- `features/<domain>/components|hooks|schemas|services`
- `components/ui`, `components/layout`, `lib/api`, `lib/auth`, `lib/permissions`

### 4.2 Backend

NestJS modules are organized by business capability. Each module uses presentation/controller, application commands/queries, domain rules/policies, and infrastructure repositories/adapters.

Initial modules:
- `auth`, `identity`, `organization`, `master-data`
- `sales`, `printing`, `engineering`
- `procurement`, `inventory`, `finance`
- `workflow`, `document-numbering`, `audit`
- `attachments`, `notifications`, `reporting`, `integration`

Keep module dependencies explicit. Do not allow controllers to contain business rules or modules to write directly into another module's tables. Use application interfaces/domain events for cross-module collaboration. Start with in-process domain events and transactional outbox where asynchronous delivery is required.

### 4.3 Persistence and ORM decision

- PostgreSQL is the system of record.
- Prisma is the recommended default ORM for type-safe CRUD, schema workflow, and developer productivity.
- TypeORM remains a viable alternative if its entity/unit-of-work conventions fit the team better.
- Do not operate Prisma and TypeORM concurrently against the same business tables in production. Choose one migration owner and one transaction model.
- Use parameterized raw SQL where PostgreSQL-specific capabilities are needed: RLS policies, `SET LOCAL`, row locks, partial indexes, exclusion constraints, and advanced reporting.
- ORM abstraction must not hide transaction boundaries or tenant context.

## 5. Domain and database design

### 5.1 PostgreSQL schemas

| Schema | Responsibility |
|---|---|
| `core` | organization, business_unit, user, role, permission, membership |
| `mdm` | customer, vendor, item, UOM, warehouse, currency, tax and reference data |
| `sales` | inquiry, quotation, sales_order, contract reference |
| `printing` | estimate, job_order, BOM, routing, production, QC, costing |
| `engineering` | project, WBS, BOQ, budget version, fabrication, installation, progress, retention |
| `procurement` | PR, RFQ, vendor quote, PO, receipt reference, invoice match |
| `inventory` | stock ledger, balance, reservation, transfer, valuation/cost layer |
| `finance` | COA, fiscal period, journal, journal line, AP, AR, receipt, payment |
| `workflow` | approval definition, instance, step, action, delegation |
| `audit` | append-only audit events and security events |
| `integration` | outbox, inbox, external reference, idempotency |

### 5.2 Common transaction columns

Transactional records should normally include:
- `id` UUID primary key.
- `organization_id` UUID, required.
- `business_unit_id` UUID where BU ownership applies.
- `document_no`, `document_date`, `status`.
- `created_at`, `created_by`, `updated_at`, `updated_by`.
- `version` integer for optimistic concurrency.
- `submitted_at`, `approved_at`, and actor references where relevant.
- `deleted_at` only for eligible draft/master records; posted ledgers are never soft-deleted.

Use composite foreign keys where necessary to ensure referenced BU belongs to the same organization. Store money in `numeric(p,s)`, never floating point. Store timestamps as `timestamptz`; define a company timezone policy. Add unique constraints for document numbers scoped by organization, BU, document type, and fiscal year as appropriate.

### 5.3 Initial entity groups

- Core: Organization, BusinessUnit, User, Role, Permission, UserRole, UserBUScope.
- MDM: Customer, Vendor, Item, ItemCategory, UOM, Warehouse, WarehouseLocation, Currency, PaymentTerm.
- Sales: Inquiry, Quotation, QuotationLine, SalesOrder, SalesOrderLine.
- Printing: PrintEstimate, PrintEstimateCostLine, JobOrder, JobMaterial, RoutingStep, ProductionReport, QCInspection, ReworkOrder, JobCostEntry.
- Engineering: Project, ProjectContract, WBS, BOQLine, BudgetVersion, BudgetLine, FabricationOrder, InstallationReport, ProgressClaim, Retention.
- Procurement: PurchaseRequisition, PRLine, RFQ, VendorQuotation, PurchaseOrder, POLine, GoodsReceipt, SupplierInvoice, MatchException.
- Inventory: StockLedger, StockBalance, StockReservation, StockTransfer, InventoryCostLayer.
- Finance: Account, FiscalPeriod, Journal, JournalLine, ARInvoice, ARReceipt, APInvoice, APPayment, CashTransaction, PostingRule.
- Workflow/Audit: ApprovalDefinition, ApprovalInstance, ApprovalStep, ApprovalAction, AuditEvent, OutboxEvent, IdempotencyRecord.

ERD is a deliverable for the next design iteration; table list above is logical scope, not a final physical schema.

## 6. Tenant isolation, authorization, and security

### 6.1 Organization and BU context

Even though the initial deployment has one legal entity and three BUs, every tenant-scoped business transaction carries `organization_id`; BU-scoped records also carry `business_unit_id`. RLS enforces organization isolation. A separate authorization policy enforces user's allowed BU set and business action permissions.

### 6.2 PostgreSQL RLS baseline

Example policy for a tenant-scoped table:

```sql
ALTER TABLE procurement.purchase_requisition ENABLE ROW LEVEL SECURITY;
ALTER TABLE procurement.purchase_requisition FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_purchase_requisition
ON procurement.purchase_requisition
USING (
  organization_id =
    NULLIF(current_setting('app.organization_id', true), '')::uuid
)
WITH CHECK (
  organization_id =
    NULLIF(current_setting('app.organization_id', true), '')::uuid
);
```

Implementation requirements:
1. Runtime application role is not superuser, table owner, or `BYPASSRLS`.
2. Enable and force RLS on every tenant-owned table, including child/ledger tables.
3. Set `app.organization_id` and user/BU context using transaction-local settings (`SET LOCAL` or parameterized `set_config(..., true)`) inside the same transaction as protected queries.
4. Never set tenant context as a persistent pooled connection/session setting.
5. Missing context must return no rows / reject writes (deny-by-default).
6. Test policies using the actual runtime role, not database owner.
7. RLS is defense-in-depth; NestJS must still validate role, resource ownership, and BU scope.
8. Review SECURITY DEFINER functions, views, background workers, exports, and reporting paths for RLS bypass.

### 6.3 RBAC + ABAC

RBAC answers which actions a role may perform; ABAC/resource checks answer whether the actor may act on this document, BU, project, amount, state, and ownership.

Initial roles: System Admin, Sales, Printing Manager, Production Operator, Project Manager, Engineering Manager, Procurement, Warehouse, Finance, Director, Auditor/Read-only.

Examples:
- Sales creates quotation and submits JO, but cannot approve own JO.
- Printing Manager approves JO and controls production reporting.
- Project Manager maintains project/WBS and submits budget.
- Engineering Manager approves project budget level 1.
- Director approves thresholds/exception level 2.
- Procurement manages vendor/RFQ/PO according to authority.
- Warehouse posts permitted stock movements, not arbitrary financial journals.
- Finance manages subledger/GL and period close.
- System Admin manages identity/configuration but cannot bypass maker-checker for business approval.

No fail-open bootstrap: initial administrator must be provisioned through a controlled one-time seed/CLI/owner procedure, with forced credential rotation and audit. Do not infer ADMIN because no admin row exists.

### 6.4 Security checklist

- Validate input with strict DTO/schema validation; reject unknown fields.
- Parameterized SQL only; no string-concatenated SQL.
- Authentication with secure, HTTP-only, SameSite cookies or a documented token strategy; protect state-changing browser requests against CSRF where applicable.
- Rate limit login and sensitive endpoints; lockout/step-up policy for privileged operations.
- Secrets outside source control; rotate credentials; use least-privilege DB roles.
- Audit login, authorization failures, approvals, posting, exports, master changes, and privileged administration.
- Private object storage; signed short-lived download URLs; validate file type/size and scan uploads.
- Security headers, TLS, dependency/container scanning, secret scanning, and backup encryption.
- Never expose internal database IDs or unrestricted tenant data in reports/exports.

## 7. Workflow and transaction integrity

### 7.1 Approval lifecycle

Typical states: `DRAFT → SUBMITTED → PENDING_APPROVAL → APPROVED`; alternate paths: `REJECTED`, `CANCELLED`, `WITHDRAWN`, `RETURNED_FOR_REVISION`.

Approval engine capabilities:
- Sequential and parallel steps, role/user/amount/BU-based routing.
- Maker-checker; no self-approval.
- Delegation with effective dates and scope.
- Thresholds, escalation, due dates, reminders.
- Mandatory rejection/return reason.
- Immutable approval history and resubmission version.
- Concurrency protection so only one valid decision wins.

Never allow arbitrary `PATCH status`. Use explicit commands such as `submit`, `approve`, `reject`, `return`, `cancel`.

### 7.2 Example PR submission transaction

Within one database transaction:
1. Establish authenticated organization/user/BU context using transaction-local settings.
2. Lock PR header and verify version/state.
3. Validate requester, lines, supplier/item/project references, and required fields.
4. Calculate budget availability from approved budget less actual and committed amounts.
5. Validate policy and approval route.
6. Create approval instance and steps.
7. Change PR state to submitted and increment version.
8. Write immutable audit event and transactional outbox event.
9. Commit atomically.

On failure, no partial approval, status, or commitment is left behind.

### 7.3 Concurrency and idempotency

- Use `SELECT ... FOR UPDATE` for critical stock/budget/document posting aggregates, or a documented equivalent.
- Use optimistic `version` checks for normal edits.
- Use unique idempotency key scoped by organization, actor, and operation for retryable POST commands.
- Add database constraints for nonnegative quantities, unique document numbers, valid period, balanced journal, and legal state relationships.
- Use transactional outbox for reliable external notifications/integration; consumers use inbox/deduplication.
- Do not rely on frontend button disabling for duplicate prevention.

## 8. API design

Base path: `/api/v1`. Publish OpenAPI/Swagger and consistent error format.

| Domain | Example endpoints |
|---|---|
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| Master Data | `GET/POST /customers`, `GET/POST /items`, `GET /warehouses` |
| Sales | `POST /sales/quotations`, `POST /sales-orders` |
| Printing | `POST /printing/estimates`, `POST /printing/jobs`, `POST /printing/jobs/:id/submit`, `POST /printing/jobs/:id/production-reports` |
| Engineering | `POST /projects`, `POST /projects/:id/budget/submit`, `GET /projects/:id/cost-control` |
| Procurement | `POST /purchase-requisitions`, `POST /purchase-requisitions/:id/submit`, `POST /purchase-orders` |
| Inventory | `POST /inventory/receipts`, `POST /inventory/issues`, `POST /inventory/transfers`, `POST /inventory/transactions/:id/reverse` |
| Finance | `POST /finance/journals`, `POST /finance/journals/:id/post`, `GET /finance/trial-balance` |
| Workflow | `GET /approvals/inbox`, `POST /approvals/:id/approve`, `POST /approvals/:id/reject` |
| Reporting | `GET /reports/inventory-valuation`, `GET /reports/job-costing`, `GET /reports/project-cost-control` |

Mutating commands require authentication, authorization, validation, transaction boundary, audit, and idempotency where retry is possible. Use pagination/filter allowlists, field-level response control, and correlation IDs. Return stable error codes; never leak SQL/database internals.

## 9. Frontend application and UX

Primary navigation:
1. Dashboard
2. Master Data
3. Sales
4. Printing
5. Engineering / Projects
6. Procurement
7. Inventory / Warehouse
8. Finance
9. Workflow & Approval
10. Reports
11. Administration

Core screen patterns:
- Searchable list with filters, saved views, pagination, export permission.
- Detail page with status, document history, attachments, related documents, audit timeline.
- Draft form with explicit save/submit actions and validation summary.
- Approval inbox with amount, BU/project, requester, SLA, evidence, and approve/reject/return actions.
- Operational workbench for production, warehouse, project progress, and finance posting.
- Drill-through from dashboard KPI to source transaction.

Never use menu visibility as a security boundary. Show disabled/hidden actions based on permissions for usability, but backend must independently enforce every command.

## 10. Reporting and auditability

Operational dashboards:
- Printing: jobs due, production plan vs actual, material shortage, reject/waste, estimated vs actual HPP.
- Engineering: project progress, WBS budget vs actual vs committed, ETC/EAC, margin, retention, overdue milestones.
- Procurement: PR/PO cycle time, pending approvals, supplier delivery/quality, price variance.
- Inventory: on-hand/reserved/available, stock aging, slow-moving, valuation, stock movement.
- Finance: AP/AR aging, cash position, GL trial balance, P&L, balance sheet, cash flow.

Every report must declare its security scope, as-of date/time, currency, filters, and source. Financial and stock reports must reconcile to ledger/subledger. Audit events should capture actor, action, entity, entity ID, organization/BU, timestamp, correlation ID, before/after or controlled change summary, and source channel. Restrict audit table writes to dedicated append path; no ordinary update/delete permission.

## 11. Repository target structure

Proposed target monorepo layout (introduce incrementally; do not move/delete existing Oracle POC assets in this documentation change):

```text
mnm-poc/
├── apps/
│   ├── web/                    # Next.js frontend (future)
│   └── api/                    # NestJS API (future)
├── packages/
│   ├── contracts/              # OpenAPI-generated/shared API contracts
│   ├── validation/             # Shared validation schemas where appropriate
│   ├── config/                 # Shared lint/tsconfig
│   └── ui/                     # Shared UI primitives (optional)
├── database/
│   ├── migrations/             # PostgreSQL migrations (future)
│   ├── seeds/                  # Synthetic development data only
│   ├── policies/               # RLS and grants
│   └── tests/                  # DB/RLS/constraint tests
├── docs/
│   ├── MBMS-MVP-APEXlang.md    # Existing Oracle POC specification
│   └── MNM-ERP-SOLUTION-BLUEPRINT-NEXTJS-NESTJS-POSTGRESQL-R1.md
├── apex/                       # Existing Oracle APEX POC — preserve
├── dist/                       # Existing generated artifact — preserve
├── tools/                      # Existing generators — preserve
├── tests/
│   ├── e2e/                    # Existing Oracle POC tests — preserve
│   └── acceptance/             # Future target acceptance tests
└── infrastructure/
    ├── docker/
    ├── compose/
    ├── github-actions/
    ├── terraform/
    └── monitoring/
```

Monorepo tooling (pnpm workspaces + Turborepo/Nx) can be selected during implementation. Avoid premature package extraction; keep domain ownership clear.

## 12. Local development and deployment

### 12.1 Docker Compose services

Development compose should include:
- `web`: Next.js.
- `api`: NestJS.
- `postgres`: PostgreSQL with persistent named volume and health check.
- `redis`: optional, only when background queue/cache use is approved.
- `worker`: optional separate process using the same backend domain/application packages.
- Object storage emulator optional for local integration tests.

Do not expose PostgreSQL publicly. Use separate app/migration/admin database roles. Production secrets must be injected securely, not committed in Compose files.

### 12.2 Production topology

HTTPS reverse proxy / Cloudflare edge → Next.js and NestJS → private PostgreSQL network. Object storage is private. Backups are encrypted and stored separately from the database host. Monitoring covers application health, DB connections/locks, queue lag, storage, backup freshness, and security events.

OCI or another Linux hosting environment can be used. Exact compute/storage sizing and cost should be decided from measured workload, availability target, backup retention, and provider pricing—not guessed in this blueprint.

### 12.3 CI/CD pipeline

1. Formatting, lint, typecheck.
2. Unit tests.
3. Secret/dependency/static security scans.
4. Build web and API.
5. Start ephemeral PostgreSQL; apply migrations from empty DB and upgrade fixture DB.
6. Integration tests including RLS using non-owner runtime role.
7. API contract/OpenAPI validation.
8. Playwright E2E against seeded synthetic tenant data.
9. Build/publish immutable container images.
10. Deploy DEV automatically.
11. UAT approval gate.
12. Production migration/deploy with backup, health check, and rollback/forward-fix plan.

Database migration is a controlled release artifact. Never auto-run destructive schema reset in production.

## 13. Test strategy and acceptance criteria

### 13.1 Test layers

- Unit: domain calculations, costing, budget, approval routing, state transitions.
- Integration: repositories, transactions, constraints, RLS, locks, outbox.
- API: authentication, RBAC/ABAC, validation, error contract, idempotency.
- E2E: user workflows across frontend and API.
- Security: tenant isolation, BU scope, privilege escalation, injection, CSRF, upload, secrets, audit tampering.
- Performance: expected 20–50 concurrent users, posting contention, reports, connection pool.
- Migration: fresh install, upgrade from previous schema, rollback/forward recovery.

### 13.2 Mandatory acceptance scenarios

1. Printing JO cannot enter production before approval.
2. Concurrent inventory issue cannot make stock negative.
3. A project cannot exceed approved budget without authorized budget revision/override.
4. PR budget availability includes actual and committed amounts without double counting.
5. A maker cannot approve their own document, even with an administrative role.
6. Posted inventory transaction cannot be updated/deleted; reversal creates a traceable event.
7. Every posted financial journal is balanced (debits = credits).
8. User cannot read/write another organization’s records, even by guessing UUIDs or calling API directly.
9. User cannot access an unauthorized BU or project.
10. Tenant context does not leak between pooled database connections.
11. Retried idempotent command does not create duplicate stock movement, approval, invoice, or journal.
12. Source document can be traced to stock ledger, subledger, and GL journal.
13. Approval decision race results in one valid outcome only.
14. Audit history is append-only for ordinary application roles.
15. Reversal and resubmission preserve complete document history.

## 14. Delivery roadmap

| Phase | Scope | Exit criteria |
|---|---|---|
| 0 — Discovery & design | BPMN, FRS, rules, role/approval matrix, ERD, UX, migration strategy | Business owner signs off process and controls |
| 1 — Platform foundation | Auth, organization/BU, RBAC/ABAC, RLS, MDM, numbering, approval, audit | Tenant/BU/security tests pass |
| 2 — Procurement & Inventory | PR, RFQ, PO, GR, stock ledger, reservation, issue/return, valuation | Concurrency and no-negative-stock tests pass |
| 3 — Printing | Estimate, JO, BOM/routing, planning, production, QC, costing | End-to-end job and cost reconciliation pass |
| 4 — Engineering | Project, WBS/BOQ, budget, fabrication, installation, progress, retention, EAC | Project budget/progress/cost controls pass |
| 5 — Finance | COA, GL, AP, AR, cash, subledger posting, reports | Balanced journals and reconciliations pass |
| 6 — Enterprise readiness | Regression, performance, security, UAT, backup/restore, production ops | Formal go-live checklist approved |

Finance posting rules, chart of accounts, dimensions, and period controls must be designed in Phase 0 and implemented alongside source transactions—not bolted on after operations go live.

## 15. Migration and coexistence strategy

1. Treat existing Oracle APEX POC as business behavior reference, not code to translate line-by-line.
2. Inventory existing tables, packages, views, approval rules, numbering, and synthetic scenarios.
3. Map Oracle data concepts to PostgreSQL target model; document semantic differences and data ownership.
4. Define migration cutover boundaries by module and document lifecycle.
5. Build reconciliation reports for master data, open documents, stock quantity/value, project commitments, and GL balances.
6. Use controlled one-way migration or API integration during coexistence; avoid uncontrolled dual writes.
7. Freeze source transactions at cutover, reconcile, migrate, validate, then enable target posting.
8. Retain source audit/reference IDs for traceability.
9. Run parallel validation for agreed periods before retiring legacy paths.

Only synthetic data belongs in this public POC repository. Production/customer/employee/vendor secrets and personal data must never be committed.

## 16. Risks and decisions still required

| Topic | Current recommendation | Decision needed before build |
|---|---|---|
| ORM | Prisma default; TypeORM alternative | Select one ORM and migration owner |
| Authentication | Secure session/OIDC or NestJS-managed JWT | Identity provider, SSO, MFA policy |
| Inventory valuation | Define weighted average/FIFO after accounting review | Formal valuation policy and landed-cost handling |
| Costing | Standard + actual | Allocation drivers and variance treatment |
| Revenue recognition | Keep extension point | Contract accounting policy and applicable standards |
| Multi-tenancy | Organization RLS + BU authorization | Whether future external tenants are in scope |
| File storage | Private S3-compatible storage | Provider, retention, malware scanning |
| Deployment | Dockerized Linux; OCI candidate | Availability, RTO/RPO, sizing, budget |
| UI reference | KCSI dashboard template | Confirm license/permission for reuse |
| Reporting | Transactional views initially | KPI definitions and close/reconciliation ownership |

## 17. Definition of Done per module

A module is not complete until it has:
- Approved process map, FRS, business rules, and role/approval matrix.
- Reviewed logical/physical data model, constraints, indexes, and migration.
- API contract, authorization policy, and documented error behavior.
- UI list/detail/form/actions with validation and accessible feedback.
- RLS, BU/resource authorization, and negative security tests.
- Atomic transaction, concurrency, idempotency, and recovery tests where applicable.
- Audit trail, document traceability, and operational observability.
- Unit, integration, API, E2E, and regression coverage.
- User/admin documentation, deployment procedure, backup/restore and rollback plan.

## 18. Next design artifacts

The next revision should produce these detailed, reviewable artifacts before broad implementation:
1. Business Process Architecture and BPMN per value stream.
2. Functional Requirements Specification (FRS) and Business Rules Catalog.
3. Role, Permission, BU Scope, and Approval Matrix.
4. Screen Catalog and desktop wireframes.
5. Logical ERD, physical ERD, and Data Dictionary.
6. PostgreSQL RLS/GRANT policy matrix and automated policy tests.
7. NestJS module contracts and domain event catalog.
8. OpenAPI specification and API error/idempotency conventions.
9. Finance posting matrix and inventory valuation specification.
10. Migration/reconciliation plan from Oracle POC.
11. Docker Compose, CI/CD, backup/restore, monitoring and runbook.

---

## Appendix A — Reference repositories

- Backend starter/reference: https://github.com/lavenderika/kcsi-backend-dashboard
- Frontend dashboard reference: https://github.com/lavenderika/kcsi-dashboard-template
- Current MBMS POC: https://github.com/iwanhe/mnm-poc

The reference repositories inform technology and UI conventions only. Their code, license, dependency versions, security posture, and permission for reuse must be independently reviewed before copying or adopting implementation.

## Appendix B — Existing POC relationship

The existing Oracle APEX assets, installation scripts, demo users, Playwright tests, APEXlang skills, and deployment workflows remain intact. The target Next.js/NestJS/PostgreSQL implementation should be introduced alongside these assets in a controlled manner. Do not overwrite the Oracle POC or use real MNM data in the public repository.
