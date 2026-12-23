# MemSubs Verified System & User Flows

All diagrams below reflect verified code paths in the current repository.

---

## 1. Authentication & Session Flow

Verified in `src/app/api/auth/login/route.ts`, `src/lib/mysql-auth-server.ts`, `src/proxy.ts`, and `src/app/api/auth/logout/route.ts`.

```mermaid
flowchart TD
    Start["User submits /login form"] --> Origin["verifySameOriginRequest()"]
    Origin --> Rate["Rate limit: 15/min IP + 20/5min account"]
    Rate --> Auth["Verify username/email + scrypt password"]
    Auth -- Invalid --> Err401["Return 401 (dummy scrypt on unknown user)"]
    Auth -- Valid --> Session["Create hashed Session row in MySQL"]
    Session --> Cookie["Set HttpOnly SameSite=Lax cookie"]
    Cookie --> Role{"Check user.role"}
    Role -- super_admin --> SA["Redirect to /super-admin"]
    Role -- business_admin --> BizCheck{"Active & within subscription dates?"}
    BizCheck -- Yes --> BA["Redirect to /business"]
    BizCheck -- No --> Blocked["Redirect to /account-status?reason=..."]
```

---

## 2. Super Admin Portal Flow

Verified in `src/app/super-admin/layout.tsx`, `src/components/layout/super-admin-sidebar.tsx`, and `src/app/api/admin/**`.

```mermaid
flowchart LR
    SA["Super Admin (/super-admin)"] --> Dash["Dashboard (/api/admin/overview)"]
    SA --> Biz["Businesses (/api/admin/businesses)"]
    SA --> Pay["Payments (/api/admin/payments)"]
    SA --> Ren["Renewals (/api/admin/renewals)"]
    SA --> Set["Settings (/api/admin/saas-plans, /api/admin/settings)"]
    Biz --> Details["Business Details: Features, Password Reset, Archive/Restore, DPDP Member Erasure"]
```

---

## 3. Business Admin Portal Flow

Verified in `src/app/business/layout.tsx`, `src/components/layout/business-sidebar.tsx`, and `src/app/api/business/**`.

```mermaid
flowchart LR
    BA["Business Admin (/business)"] --> Dash["Dashboard (KPIs, Collect Balance, Quick Lead)"]
    BA --> Mem["Members (/api/business/members, Import/Export, Pause/Archive)"]
    BA --> Leads["Leads (if leads_management_enabled)"]
    BA --> RP["Renewals & Payments (Renewals, Balances, Ledger)"]
    BA --> Set["Settings (Profile, Branding, Features, Plans, Templates, Public Form)"]
```

---

## 4. Business Creation & Management Flow

Verified in `src/app/api/admin/businesses/route.ts`, `src/app/api/admin/businesses/[id]/route.ts`, `archive/route.ts`, `restore/route.ts`, and `members/route.ts`.

```mermaid
flowchart TD
    Create["Super Admin POST /api/admin/businesses"] --> Tx["MySQL Transaction: Business + Business Admin User + Initial SaasSubscription + Optional SaasPayment"]
    Tx --> Active["Business Active"]
    Active --> Update["PATCH /api/admin/businesses/[id] (Edit profile, plan, capacity override, feature flags)"]
    Active --> Suspend["Suspend / Archive (POST .../archive)"]
    Suspend --> Restore["Restore (POST .../restore)"]
    Active --> Erasure["DPDP Hard Delete Members (DELETE .../members -> delete logs, attendance, pauses, members -> unlink photos)"]
```

---

## 5. Member Management Flow

Verified in `src/app/api/business/members/route.ts` and `src/app/api/business/members/[id]/*`.

```mermaid
flowchart TD
    Add["POST /api/business/members"] --> Lock["FOR UPDATE Business row lock + Capacity check"]
    Lock --> Create["Create Member + Initial Membership + Optional MemberPayment"]
    Create --> Profile["Member Profile (/business/members/[id])"]
    Profile --> Edit["PATCH /api/business/members/[id]"]
    Profile --> Pause["POST .../pause (if membership_pause_enabled)"]
    Profile --> Archive["POST .../archive (Soft delete, retains history)"]
    Archive --> Restore["POST .../restore (Re-checks capacity)"]
```

---

## 6. Membership Renewal Flow

Verified in `src/app/api/business/members/[id]/operations/route.ts` and `src/lib/mysql-business-server.ts`.

```mermaid
flowchart TD
    Open["Open Renew Modal"] --> Calc["getMemberAuthoritativeFinancialTotals() -> Previous Balance + New Plan Fee - Discount"]
    Calc --> Submit["POST /api/business/members/[id]/operations (action: renewal)"]
    Submit --> Tx["MySQL Transaction with FOR UPDATE Member lock"]
    Tx --> Keep["Preserve all previous Membership & MemberPayment rows"]
    Keep --> NewCycle["Create new Membership period (start_date, end_date, grace_until_date)"]
    NewCycle --> Alloc["Record new MemberPayment (if paidAmount > 0)"]
    Alloc --> UpdateStatus["Update member status & return updated totals"]
```

---

## 7. Payment Collection Flow

Verified in `src/app/business/renewals-payments/page.tsx`, `src/app/api/business/members/[id]/operations/route.ts`, and `src/lib/mysql-business-server.ts`.

```mermaid
flowchart TD
    Collect["Business Admin opens Collect Balance"] --> Mode["Choose mode (UPI / Cash / Bank Transfer)"]
    Mode --> Save["POST /api/business/members/[id]/operations (action: payment)"]
    Save --> Validate["Validate amount > 0 & membership ownership"]
    Validate --> Insert["Insert MemberPayment + Update Membership paid_amount & balance_amount"]
    Insert --> Done["Return saved payment -> Show receipt, Sonner toast & confetti"]
```

---

## 8. Outstanding Balance Calculation Flow

Verified in `src/lib/member-financials.ts` (`getMemberAuthoritativeFinancialTotals`, `calculateRenewalBalanceSummary`).

```mermaid
flowchart TD
    Inputs["All non-cancelled Memberships for Member + MemberPayments"] --> TermLoop["For each Membership term: effectiveDue = max(0, final_amount - paid_amount)"]
    TermLoop --> Sum["totalPending = sum of pending dues across all terms"]
    Sum --> Display["Consistent display in: Member Profile, Renewals & Payments, and Renew Modal"]
    Display --> RenewMath["Total Payable = Previous Outstanding Balance + New Renewal Charge"]
```

---

## 9. Attendance Flow (Manual & GPS-Verified QR)

Verified in `src/app/api/business/attendance/route.ts`, `src/app/a/[qr-token]/qr-checkin-form.tsx`, `src/app/api/public/attendance/qr-checkin/route.ts`, and `src/lib/mysql-attendance-server.ts`.

```mermaid
flowchart TD
    Scan["Member opens /a/[qr-token]"] --> GPS["Browser GPS reading"]
    GPS --> Acc{"GPS accuracy <= 100 m?"}
    Acc -- No --> BlockGPS["Block check-in & ask user to move near entrance"]
    Acc -- Yes --> Post["POST /api/public/attendance/qr-checkin"]
    Post --> ServerChecks["Server verifies: business active, qr_attendance_enabled, distance <= 100 m, rate limit"]
    ServerChecks --> Lookup["Indexed phoneDigits lookup (take: 25) + 4-digit PIN check"]
    Lookup --> Dup{"Already checked in today?"}
    Dup -- Yes --> Err409["Return 409 alreadyCheckedIn"]
    Dup -- No --> Save["Insert MemberAttendance row -> Confirm check-in"]
```

---

## 10. Feature Enablement Hierarchy Flow

Verified in `src/components/super-admin/business-details-view.tsx`, `src/app/api/admin/businesses/[id]/route.ts`, `src/components/layout/business-sidebar.tsx`, and `src/app/api/business/public-enquiry/route.ts`.

```mermaid
flowchart TD
    SA["Super Admin Business Details -> Features"] --> MainLeads["leads_management_enabled (Main Switch)"]
    MainLeads -- Off --> LockAll["Hide Leads menu, block all Leads & Public Enquiry APIs (403), close /e/[slug], lock sub-toggle"]
    MainLeads -- On --> SubEnquiry["public_enquiry_feature_enabled (Sub-Switch)"]
    SubEnquiry -- Off --> BlockForm["Leads stays open; hide Public Form in Settings, reject /api/business/public-enquiry (403), close /e/[slug]"]
    SubEnquiry -- On --> BizToggle["Business Admin public_enquiry_enabled controls live /e/[slug] open/closed state"]
```

---

## 11. Public Enquiry Form Flow

Verified in `src/app/e/[business-slug]/page.tsx`, `src/app/api/public/enquiries/route.ts`, and `src/lib/mysql-leads-server.ts`.

```mermaid
flowchart TD
    Visit["Visitor opens /e/[business-slug]"] --> Gate{"business active AND leads_management_enabled AND public_enquiry_feature_enabled AND public_enquiry_enabled?"}
    Gate -- No --> Closed["Show Enquiry Form Currently Closed (redact phone, logo, options)"]
    Gate -- Yes --> Form["Render branded Public Enquiry Form"]
    Form --> Submit["POST /api/public/enquiries"]
    Submit --> Guards["Same-origin check + Honeypot + Rate limit (8 / 10min IP) + Re-verify feature flags"]
    Guards --> DupCheck{"Existing lead with same phone in this business?"}
    DupCheck -- Yes --> Append["Append repeat enquiry note & PublicEnquirySubmission (60s double-click guard)"]
    DupCheck -- No --> NewLead["Create Lead (source: public_enquiry_form) + PublicEnquirySubmission + Business Notification"]
```
