import app from "./app";
import { prisma } from "./db";
import { env } from "./settings";

const server = app.listen(env.port, "0.0.0.0", () => {
  console.log(`API listening on 0.0.0.0:${env.port}`);
});

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
