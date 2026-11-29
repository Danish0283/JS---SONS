import app from "./app";
import { prisma } from "./db";
import { env } from "./settings";

const server = app.listen(env.port, () => {
  console.log(`API listening on port ${env.port}`);
});

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
