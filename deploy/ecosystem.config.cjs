// ============================================================================
// MemSubs Production PM2 Configuration (Ubuntu 24.04 LTS)
// Start:   pm2 start /var/www/memsubs/current/deploy/ecosystem.config.cjs --env production
// Reload:  pm2 reload memsubs --update-env
// Persist: pm2 save && pm2 startup systemd -u memsubs --hp /home/memsubs
// ============================================================================

module.exports = {
  apps: [
    {
      name: "memsubs",
      cwd: "/var/www/memsubs/current",
      script: "node_modules/next/dist/bin/next",
      args: "start -H 127.0.0.1 -p 3000",
      instances: 1, // Increase to 2 (cluster) on 2+ vCPU VPS after confirming DB-backed rate limits
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      max_memory_restart: "768M",
      min_uptime: "10s",
      max_restarts: 10,
      restart_delay: 3000,
      kill_timeout: 10000,
      listen_timeout: 15000,
      merge_logs: true,
      out_file: "/var/log/memsubs/pm2-out.log",
      error_file: "/var/log/memsubs/pm2-error.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
      env_production: {
        NODE_ENV: "production",
        PORT: 3000,
        HOSTNAME: "127.0.0.1",
      },
    },
  ],
};
