# WAIKORA — Security Incident Response Plan

## 1. Severity Classification
- **SEV-1 (Critical):** Active unauthorized access, cross-tenant data exposure, leaked `SUPABASE_SERVICE_ROLE_KEY` / `WAIKORA_SESSION_SECRET`, ransomware/VPS root compromise, or total production outage. Target response: **< 15 minutes**.
- **SEV-2 (High):** Brute-force/DDoS degrading service, failed deployment causing partial outage, broken billing/attendance check-in, or newly disclosed critical CVE affecting production runtime. Target response: **< 1 hour**.
- **SEV-3 (Medium):** Isolated non-security bug, elevated 5xx errors on secondary feature, or non-reachable dependency advisory. Target response: **< 1 business day**.

## 2. Six-Step Incident Playbook
1. **Detect & Triage:** Correlate alerts (Sentry `WK-ERR-*` ID, Nginx `waikora.error.log`, PM2 logs, Supabase Auth logs). Assign an Incident Commander.
2. **Contain:**
   - *Suspected credential/session compromise:* Rotate `WAIKORA_SESSION_SECRET`, `WAIKORA_RATE_LIMIT_SALT`, and `SUPABASE_SERVICE_ROLE_KEY` in Supabase & `/var/www/waikora/shared/.env.production`; revoke active Supabase sessions (`auth.admin.signOut` / password reset); reload PM2.
   - *Abusive IP / bot wave:* Tighten Nginx rate limits or block offending CIDR via UFW/Cloud firewall.
   - *Faulty release:* Immediately execute `deploy/rollback.sh`.
   - *Compromised tenant QR link:* Super Admin regenerates `attendance_qr_token` (or temporarily disables `qr_attendance_enabled`) immediately.
3. **Preserve Evidence:** Archive relevant slices of `/var/log/nginx/waikora.*.log`, `/var/log/waikora/pm2-*.log`, and `activity_logs` / `member_attendance_audit_logs` before restarting or rebuilding. Never expose secrets in incident tickets.
4. **Eradicate:** Patch root cause in code/SQL, add a regression test to `tests/`, verify via `npm test && npm run lint && npm run build`.
5. **Recover:** Deploy verified fix via `deploy/deploy.sh`, confirm live health checks, monitor error rates for 24 hours.
6. **Post-Incident Review (Within 48 Hours):** Document timeline, root cause, affected tenants, preventive action items, and notify impacted businesses/users if personal data was exposed (in accordance with applicable data-protection regulations, e.g., India DPDP Act).
