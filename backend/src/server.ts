import { createApp } from "./app";
import { env } from "./config/env";

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(
    `[memsubs-backend] listening on http://localhost:${env.PORT} (${env.NODE_ENV}, storage=${
      env.hasDatabaseUrl ? "mysql" : "local-fallback"
    })`
  );
});

const shutdown = (signal: string) => {
  console.log(`[memsubs-backend] received ${signal}, shutting down gracefully...`);
  server.close(() => {
    process.exit(0);
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
