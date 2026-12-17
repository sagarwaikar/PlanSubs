# MemSubs — Ubuntu 24.04 LTS VPS Server Hardening Guide

## 1. SSH Hardening (Verify Key Login BEFORE Disabling Passwords!)
1. Copy your SSH public key to `/home/memsubs/.ssh/authorized_keys` (`chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys`).
2. Open a **second** terminal and confirm SSH key login succeeds before editing `sshd_config`.
3. Create `/etc/ssh/sshd_config.d/99-memsubs-hardening.conf`:
   ```text
   PermitRootLogin no
   PasswordAuthentication no
   KbdInteractiveAuthentication no
   PubkeyAuthentication yes
   X11Forwarding no
   MaxAuthTries 4
   ClientAliveInterval 300
   ClientAliveCountMax 2
   AllowUsers memsubs
   ```
4. Test and reload SSH safely:
   ```bash
   sudo sshd -t && sudo systemctl reload ssh
   ```

## 2. Firewall (UFW + Cloud Provider Firewall)
Only ports `22` (SSH, ideally restricted to static admin IP/VPN), `80` (ACME/HTTPS redirect), and `443` (HTTPS) should be open. Port `3000` (Next.js) MUST stay closed externally.
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
sudo ufw status verbose
```
Mirror the exact same inbound rules (`22`, `80`, `443` only) in your VPS provider's network firewall / security group.

## 3. Unattended Security Updates & Reboot Policy
```bash
sudo apt-get install -y unattended-upgrades apt-listchanges fail2ban
sudo dpkg-reconfigure -plow unattended-upgrades
```
In `/etc/apt/apt.conf.d/50unattended-upgrades`, configure automatic security updates with a controlled maintenance reboot window (e.g., `Unattended-Upgrade::Automatic-Reboot "true"; Unattended-Upgrade::Automatic-Reboot-Time "03:30";`).

## 4. File Permissions & Secret Protection
- `/var/www/memsubs/shared/.env.production`: `chown memsubs:memsubs && chmod 600`
- Application code `/var/www/memsubs/releases/*`: owned by `memsubs:memsubs`, never world-writable (`chmod -R o-w`).
- Never store `.memsubs-local-data/` in production; Supabase is mandatory.

## 5. Log Rotation (`/etc/logrotate.d/memsubs`)
```text
/var/log/memsubs/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
}
```

## 6. Nginx & PM2 Security Controls
- `deploy/nginx/memsubs.conf` disables `server_tokens`, sets `client_max_body_size 8m`, blocks dotfile access (`/.git`, `/.env`), enforces TLS 1.2/1.3, overwrites `X-Real-IP` / `X-Forwarded-For` with `$remote_addr` (preventing client IP spoofing against rate limiters), and applies Nginx rate-limit zones on `/api/auth/`, `/api/public/`, and `/api/`.
- `deploy/ecosystem.config.cjs` binds Next.js exclusively to `127.0.0.1:3000`, sets `max_memory_restart: "768M"`, and configures graceful `kill_timeout: 10000`.
