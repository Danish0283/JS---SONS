import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { Prisma, ScanAction, UnitStatus } from "@prisma/client";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { z } from "zod";
import { prisma } from "./db";
import { asyncRoute, errorHandler, HttpError, success, validate } from "./http";
import { requireAdmin, requireWorker } from "./middleware/auth";
import { hashPassword, hashToken, newToken, verifyPassword } from "./security";
import { normalizePhone } from "./phones";
import { env } from "./settings";
import { performScan } from "./services/scans";
import type { AuthRequest } from "./types";

const app = express();
const api = express.Router();
app.set("json replacer", (_key: string, value: unknown) => typeof value === "bigint" ? value.toString() : value);
app.set("trust proxy", 1);
const cookieBase = {
  httpOnly: true,
  secure: env.cookieSecure,
  sameSite: env.cookieSameSite,
  path: "/",
};

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
    return callback(new HttpError(403, "ORIGIN_NOT_ALLOWED", "Origin is not allowed"));
  },
  credentials: true,
}));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.get("/health", (_req, res) => success(res, { status: "ok" }));
app.get("/ready", asyncRoute(async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  success(res, { status: "ready" });
}));

const adminLoginLimit = rateLimit({
  windowMs: env.loginWindowMs,
  limit: env.loginMaxAttempts,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many login attempts" } },
});
const workerLoginLimit = rateLimit({
  windowMs: env.loginWindowMs,
  limit: env.loginMaxAttempts,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many login attempts" } },
});

const adminLoginSchema = z.object({
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
});
api.post("/admin/login", adminLoginLimit, asyncRoute(async (req, res) => {
  const body = validate(adminLoginSchema, req.body);
  const admin = await prisma.admin.findUnique({ where: { username: body.username } });
  if (!admin || !admin.active || !(await verifyPassword(body.password, admin.passwordHash))) {
    throw new HttpError(401, "INVALID_CREDENTIALS", "Username or password is incorrect");
  }
  const token = newToken();
  const expiresAt = new Date(Date.now() + env.adminSessionDays * 86_400_000);
  await prisma.$transaction(async (tx) => {
    await tx.adminSession.create({ data: { adminId: admin.id, tokenHash: hashToken(token), expiresAt } });
    await tx.auditLog.create({ data: { adminId: admin.id, action: "ADMIN_LOGIN", entityType: "admin", entityId: admin.id } });
  });
  res.cookie("admin_session", token, { ...cookieBase, expires: expiresAt, maxAge: env.adminSessionDays * 86_400_000 });
  success(res, { id: admin.id, username: admin.username });
}));

const workerLoginSchema = z.object({ name: z.string().trim().min(1).max(120), phone: z.string().trim().min(5).max(30) });
api.post("/worker/login", workerLoginLimit, asyncRoute(async (req, res) => {
  const body = validate(workerLoginSchema, req.body);
  const phone = normalizePhone(body.phone);
  const worker = await prisma.worker.findUnique({ where: { phone } });
  if (!worker || !worker.active || worker.name.trim().toLocaleLowerCase() !== body.name.toLocaleLowerCase()) {
    throw new HttpError(401, "INVALID_CREDENTIALS", "Worker name or phone is incorrect, or worker is inactive");
  }
  const token = newToken();
  const expiresAt = new Date(Date.now() + 30 * 86_400_000);
  await prisma.$transaction(async (tx) => {
    await tx.worker.update({ where: { id: worker.id }, data: { lastLoginAt: new Date() } });
    await tx.workerDevice.create({
      data: {
        workerId: worker.id,
        tokenHash: hashToken(token),
        expiresAt,
        lastSeenAt: new Date(),
        deviceInfo: req.get("user-agent")?.slice(0, 500),
        userAgent: req.get("user-agent")?.slice(0, 500),
      },
    });
    await tx.auditLog.create({ data: { workerId: worker.id, action: "WORKER_LOGIN", entityType: "worker", entityId: worker.id } });
  });
  res.cookie("worker_device", token, { ...cookieBase, expires: expiresAt, maxAge: 30 * 86_400_000 });
  success(res, { id: worker.id, name: worker.name, expiresAt });
}));

api.post("/admin/logout", requireAdmin, asyncRoute(async (req, res) => {
  const token = req.cookies?.admin_session as string | undefined;
  await prisma.$transaction(async (tx) => {
    if (token) await tx.adminSession.deleteMany({ where: { tokenHash: hashToken(token) } });
    await tx.auditLog.create({ data: { adminId: req.admin!.id, action: "ADMIN_LOGOUT", entityType: "admin", entityId: req.admin!.id } });
  });
  res.clearCookie("admin_session", cookieBase);
  success(res, { loggedOut: true });
}));
api.patch("/admin/password", requireAdmin, asyncRoute(async (req: AuthRequest, res) => {
  const body = validate(z.object({
    currentPassword: z.string().min(1).max(200),
    newPassword: z.string().min(12).max(200),
  }), req.body);
  const admin = await prisma.admin.findUnique({ where: { id: req.admin!.id } });
  if (!admin || !(await verifyPassword(body.currentPassword, admin.passwordHash))) {
    throw new HttpError(401, "INVALID_PASSWORD", "Current password is incorrect");
  }
  const passwordHash = await hashPassword(body.newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.admin.update({ where: { id: admin.id }, data: { passwordHash } });
    await tx.auditLog.create({
      data: { adminId: admin.id, action: "ADMIN_PASSWORD_CHANGED", entityType: "admin", entityId: admin.id },
    });
  });
  success(res, { changed: true });
}));
api.post("/worker/logout", requireWorker, asyncRoute(async (req: AuthRequest, res) => {
  await prisma.$transaction(async (tx) => {
    if (req.workerDeviceId) await tx.workerDevice.updateMany({ where: { id: req.workerDeviceId }, data: { revokedAt: new Date() } });
    await tx.auditLog.create({ data: { workerId: req.worker!.id, action: "WORKER_LOGOUT", entityType: "worker", entityId: req.worker!.id } });
  });
  res.clearCookie("worker_device", cookieBase);
  success(res, { loggedOut: true });
}));

const idParam = z.object({ id: z.string().min(1) });
const codeParam = z.object({ code: z.string().min(1).max(100) });
const pageQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  action: z.preprocess((value) => typeof value === "string" ? value.toUpperCase() : value, z.nativeEnum(ScanAction)).optional(),
  success: z.enum(["true", "false"]).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  workerId: z.string().optional(),
  itemId: z.string().optional(),
  code: z.string().optional(),
});
const customerSchema = z.object({
  name: z.string().trim().min(1).max(150),
  phone: z.string().trim().min(5).max(30).transform(normalizePhone),
  address: z.string().trim().min(1).max(500),
});
const scanSchema = z.object({
  code: z.string().trim().min(1).max(100),
  action: z.preprocess(
    (value) => typeof value === "string" ? value.toUpperCase() : value,
    z.nativeEnum(ScanAction).refine((value) => value !== ScanAction.PUBLIC_VERIFY, "Public verification is not a worker action"),
  ),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  clientEventId: z.string().trim().min(1).max(150).optional(),
  occurredAt: z.coerce.date().optional(),
  note: z.string().trim().max(1000).optional(),
  customer: customerSchema.optional(),
  replacementForCode: z.string().trim().min(1).max(100).optional(),
});

const publicVerifyLimit = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
api.get("/public/verify/:code", publicVerifyLimit, asyncRoute(async (req, res) => {
  const { code } = validate(codeParam, req.params);
  const unit = await prisma.$transaction(async (tx) => {
    const found = await tx.unit.findFirst({
      where: { code, active: true },
      include: { item: { select: { name: true, type: true } } },
    });
    await tx.scanLog.create({
      data: {
        unitId: found?.id,
        action: ScanAction.PUBLIC_VERIFY,
        success: Boolean(found),
        message: found ? "Public unit verification" : "Unit not found",
        ip: req.ip,
        deviceInfo: req.get("user-agent")?.slice(0, 500),
      },
    });
    return found;
  });
  if (!unit) throw new HttpError(404, "NOT_FOUND", "Unit not found");
  success(res, {
    code: unit.code,
    name: unit.item.name,
    type: itemTypeToApi[unit.item.type],
    status: unit.status,
  });
}));

let dashboardCache: { expiresAt: number; data: unknown } | null = null;
api.get("/admin/dashboard", requireAdmin, asyncRoute(async (_req, res) => {
  if (dashboardCache && dashboardCache.expiresAt > Date.now()) {
    success(res, dashboardCache.data);
    return;
  }
  const now = new Date();
  const istOffsetMs = 330 * 60_000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const istDayStart = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()) - istOffsetMs);
  const istMonthStart = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), 1) - istOffsetMs);
  const since7 = new Date(now.getTime() - 7 * 86_400_000);
  const since30 = new Date(now.getTime() - 30 * 86_400_000);
  const [items, workers, openClaims, totalUnits, soldUnits, soldToday, scansToday, scan7d, scan30d, sales7d, sales30d, workerSales, recentScans, inventory, expiring, chartLogs] = await Promise.all([
    prisma.item.findMany({ where: { active: true }, select: { id: true, type: true, name: true } }),
    prisma.worker.count({ where: { active: true } }),
    prisma.claim.count({ where: { status: "OPEN" } }),
    prisma.unit.count({ where: { active: true } }),
    prisma.unit.count({ where: { status: UnitStatus.SOLD, active: true } }),
    prisma.unit.count({ where: { status: UnitStatus.SOLD, soldAt: { gte: istDayStart }, active: true } }),
    prisma.scanLog.count({ where: { occurredAt: { gte: istDayStart } } }),
    prisma.scanLog.count({ where: { occurredAt: { gte: since7 } } }),
    prisma.scanLog.count({ where: { occurredAt: { gte: since30 } } }),
    prisma.scanLog.aggregate({ where: { action: ScanAction.SELL, success: true, occurredAt: { gte: since7 } }, _count: { _all: true }, _sum: { amount: true } }),
    prisma.scanLog.aggregate({ where: { action: ScanAction.SELL, success: true, occurredAt: { gte: since30 } }, _count: { _all: true }, _sum: { amount: true } }),
    prisma.scanLog.groupBy({
      by: ["workerId"],
      where: { action: ScanAction.SELL, success: true, occurredAt: { gte: istMonthStart } },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.scanLog.findMany({
      take: 10,
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      include: { worker: { select: { id: true, name: true } }, unit: { select: { code: true } } },
    }),
    prisma.unit.groupBy({ by: ["itemId", "status"], where: { active: true }, _count: { _all: true } }),
    prisma.unit.findMany({
      where: { status: UnitStatus.SOLD, warrantyExpiresAt: { gte: now, lte: new Date(now.getTime() + 30 * 86_400_000) } },
      take: 5,
      orderBy: { warrantyExpiresAt: "asc" },
      select: { id: true, code: true, warrantyExpiresAt: true, customerName: true },
    }),
    prisma.scanLog.findMany({
      where: { occurredAt: { gte: since30 } },
      select: { occurredAt: true, action: true, success: true, amount: true },
      orderBy: { occurredAt: "asc" },
    }),
  ]);
  const itemById = new Map(items.map((item) => [item.id, item]));
  const stockByType = new Map<string, number>();
  const stockByStatus = new Map<string, number>();
  const stockByItem = new Map<string, number>();
  for (const row of inventory) {
    const item = itemById.get(row.itemId);
    if (item && row.status === UnitStatus.IN_STOCK) {
      stockByType.set(item.type, (stockByType.get(item.type) ?? 0) + row._count._all);
      stockByItem.set(item.id, (stockByItem.get(item.id) ?? 0) + row._count._all);
    }
    stockByStatus.set(row.status, (stockByStatus.get(row.status) ?? 0) + row._count._all);
  }
  const salesWorkerIds = workerSales.map((row) => row.workerId);
  const salesWorkers = await prisma.worker.findMany({
    where: { id: { in: salesWorkerIds.filter((id): id is string => id !== null) } },
    select: { id: true, name: true },
  });
  const salesWorkerById = new Map(salesWorkers.map((worker) => [worker.id, worker.name]));
  const chartByDay = new Map<string, { scans: number; sales: number; amount: number }>();
  for (const log of chartLogs) {
    const day = new Date(log.occurredAt.getTime() + istOffsetMs).toISOString().slice(0, 10);
    const entry = chartByDay.get(day) ?? { scans: 0, sales: 0, amount: 0 };
    entry.scans += 1;
    if (log.action === ScanAction.SELL && log.success) {
      entry.sales += 1;
      entry.amount += Number(log.amount ?? 0);
    }
    chartByDay.set(day, entry);
  }
  const scansPerDay30: Array<{ date: string; label: string; value: number; sales: number }> = [];
  for (let offset = 29; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() - offset));
    const key = date.toISOString().slice(0, 10);
    const entry = chartByDay.get(key);
    scansPerDay30.push({ date: key, label: key, value: entry?.scans ?? 0, sales: entry?.sales ?? 0 });
  }
  const scansPerDay7 = scansPerDay30.slice(-7);
  const lowStock = items
    .map((item) => ({ id: item.id, name: item.name, type: item.type, quantity: stockByItem.get(item.id) ?? 0 }))
    .filter((item) => item.quantity <= 3)
    .slice(0, 5);
  const stockBreakdown = [...stockByType.entries()].map(([name, value]) => ({ name, value }));
  const salesPerWorker = workerSales.map((row) => ({
    workerId: row.workerId,
    name: row.workerId ? salesWorkerById.get(row.workerId) ?? "Inactive worker" : "Unknown worker",
    salesCount: row._count._all,
    amount: Number(row._sum.amount ?? 0),
  }));
  const sales7Count = sales7d._count._all;
  const sales30Count = sales30d._count._all;
  const data = {
    counts: {
      items: items.length,
      products: items.filter((item) => item.type === "PRODUCT").length,
      parts: items.filter((item) => item.type === "PART").length,
      accessories: items.filter((item) => item.type === "ACCESSORY").length,
      workers,
      activeWorkers: workers,
      openClaims,
      soldUnits,
      soldToday,
      inStock: [...stockByType.values()].reduce((total, count) => total + count, 0),
      scansToday,
      units: totalUnits,
      sales: sales30Count,
      revenue: Number(sales30d._sum.amount ?? 0),
      scans7d: scan7d,
      scans30d: scan30d,
      sales7d: sales7Count,
      sales30d: sales30Count,
      revenue7d: Number(sales7d._sum.amount ?? 0),
      revenue30d: Number(sales30d._sum.amount ?? 0),
      unitsByStatus: Object.fromEntries(stockByStatus),
    },
    chart: scansPerDay30,
    scansPerDay7,
    scansPerDay30,
    stockBreakdown: [...stockByType.entries()].map(([name, value]) => ({ name: name.toLowerCase(), value })),
    stockByType: Object.fromEntries(stockByType),
    salesPerWorker,
    lowStock,
    warranties: expiring.map((unit) => ({
      ...unit,
      expiryDate: unit.warrantyExpiresAt,
    })),
    recentScans,
  };
  dashboardCache = { data, expiresAt: Date.now() + 30_000 };
  success(res, data);
}));

function scanWhere(query: z.infer<typeof pageQuery>) {
  return {
    ...(query.action ? { action: query.action } : {}),
    ...(query.success ? { success: query.success === "true" } : {}),
    ...(query.workerId ? { workerId: query.workerId } : {}),
    ...(query.from || query.to ? { occurredAt: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } } : {}),
    ...(query.code || query.itemId ? {
      unit: {
        is: {
          ...(query.code ? { code: query.code } : {}),
          ...(query.itemId ? { itemId: query.itemId } : {}),
        },
      },
    } : {}),
  };
}
async function paginatedScans(query: z.infer<typeof pageQuery>, workerId?: string) {
  const where: Record<string, unknown> = { ...scanWhere(query), ...(workerId ? { workerId } : {}) };
  if (query.cursor) {
    const cursor = await prisma.scanLog.findUnique({ where: { id: scanCursor(query.cursor) }, select: { id: true, occurredAt: true } });
    if (!cursor) throw new HttpError(400, "INVALID_CURSOR", "Scan cursor does not exist");
    where.AND = [
      { OR: [{ occurredAt: { lt: cursor.occurredAt } }, { occurredAt: cursor.occurredAt, id: { lt: cursor.id } }] },
    ];
  }
  const scans = await prisma.scanLog.findMany({
    where: where as never,
    take: query.limit + 1,
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    include: { worker: { select: { id: true, name: true } }, unit: { select: { id: true, code: true, itemId: true, item: { select: { name: true, sku: true } } } } },
  });
  const hasMore = scans.length > query.limit;
  const data = hasMore ? scans.slice(0, query.limit) : scans;
  return { data, nextCursor: hasMore ? data[data.length - 1]?.id ?? null : null, hasMore };
}

api.get("/admin/scans", requireAdmin, asyncRoute(async (req, res) => {
  const query = validate(pageQuery, req.query);
  success(res, await paginatedScans(query));
}));

api.get("/admin/scans/stream", requireAdmin, asyncRoute(async (req, res) => {
  const resumeId = req.get("Last-Event-ID");
  const resumeRow = resumeId
    ? await prisma.scanLog.findUnique({ where: { id: scanCursor(resumeId) }, select: { id: true, createdAt: true } })
    : null;
  const latestRow = resumeRow ?? await prisma.scanLog.findFirst({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, createdAt: true },
  });
  let latestAt = latestRow?.createdAt ?? new Date(0);
  let latestId = latestRow?.id ?? 0n;
  res.status(200).set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  let busy = false;
  const send = async () => {
    if (busy || res.writableEnded) return;
    busy = true;
    try {
      const rows = await prisma.scanLog.findMany({
        where: {
          OR: [
            { createdAt: { gt: latestAt } },
            { createdAt: latestAt, id: { gt: latestId } },
          ],
        },
        take: 100,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: { worker: { select: { id: true, name: true } }, unit: { select: { id: true, code: true, itemId: true, item: { select: { name: true, sku: true } } } } },
      });
      for (const row of rows) {
        res.write(`id: ${row.id}\nevent: scan\ndata: ${JSON.stringify(row, (_key, value) => typeof value === "bigint" ? value.toString() : value)}\n\n`);
        latestAt = row.createdAt;
        latestId = row.id;
      }
      if (!rows.length) res.write(": keep-alive\n\n");
    } catch {
      if (!res.writableEnded) res.write(`event: error\ndata: ${JSON.stringify({ message: "Unable to fetch new scans" })}\n\n`);
    } finally {
      busy = false;
    }
  };
  void send();
  const timer = setInterval(() => void send(), 3000);
  req.on("close", () => clearInterval(timer));
}));

api.get("/admin/units/:code/history", requireAdmin, asyncRoute(async (req, res) => {
  const { code } = validate(codeParam, req.params);
  const { cursor, claimsCursor, limit } = validate(z.object({
    cursor: z.string().optional(),
    claimsCursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }), req.query);
  const unit = await prisma.unit.findUnique({ where: { code }, include: { item: true } });
  if (!unit) throw new HttpError(404, "NOT_FOUND", "Unit not found");
  const logWhere: Record<string, unknown> = { OR: [{ unitId: unit.id }, { relatedUnitId: unit.id }] };
  if (cursor) {
    const cursorRow = await prisma.scanLog.findUnique({ where: { id: scanCursor(cursor) }, select: { id: true, occurredAt: true } });
    if (!cursorRow) throw new HttpError(400, "INVALID_CURSOR", "Timeline cursor does not exist");
    logWhere.AND = [{ OR: [
      { occurredAt: { gt: cursorRow.occurredAt } },
      { occurredAt: cursorRow.occurredAt, id: { gt: cursorRow.id } },
    ] }];
  }
  const [logs, claims] = await Promise.all([
    prisma.scanLog.findMany({
      where: logWhere as never,
      take: limit + 1,
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      include: { worker: { select: { id: true, name: true } }, unit: { select: { code: true } } },
    }),
    prisma.claim.findMany({
      where: { unitId: unit.id },
      take: limit + 1,
      ...(claimsCursor ? { skip: 1, cursor: { id: claimsCursor } } : {}),
      orderBy: { id: "asc" },
      include: { worker: { select: { name: true } } },
    }),
  ]);
  success(res, {
    unit: serializeItem(unit.item),
    events: pageResult(logs, limit),
    claims: pageResult(claims, limit),
  });
}));

api.get("/worker/my-scans", requireWorker, asyncRoute(async (req: AuthRequest, res) => {
  const query = validate(pageQuery, req.query);
  success(res, await paginatedScans(query, req.worker!.id));
}));
api.get("/worker/catalog", requireWorker, asyncRoute(async (_req, res) => {
  const { cursor, limit } = parsePage(_req.query);
  const items = await prisma.item.findMany({
    where: { active: true },
    take: limit + 1,
    ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    orderBy: { id: "asc" },
    select: {
      id: true, name: true, sku: true, type: true, category: true, brand: true, price: true,
      description: true, warrantyMonths: true, imageUrl: true,
      _count: { select: { units: true } },
    },
  });
  const page = pageResult(items, limit);
  success(res, { ...page, data: page.data.map(serializeItem) });
}));
api.post("/worker/scan", requireWorker, asyncRoute(async (req: AuthRequest, res) => {
  const input = validate(scanSchema, req.body);
  const result = await performScan(req.worker!.id, {
    ...input,
    deviceInfo: req.get("user-agent")?.slice(0, 500),
    ip: req.ip,
  });
  if (!result.success) {
    res.status(422).json({
      success: false,
      error: {
        code: "SCAN_REJECTED",
        message: result.message,
        details: { scanLogId: result.id, duplicate: result.duplicate ?? false },
      },
    });
    return;
  }
  success(res, result);
}));

const itemFields = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  sku: z.string().trim().min(1).max(80).optional(),
  type: z.enum(["product", "part", "accessory"]).optional(),
  category: z.string().trim().max(80).optional(),
  brand: z.string().trim().max(120).optional(),
  price: z.coerce.number().min(0).max(100_000_000).optional(),
  warrantyMonths: z.coerce.number().int().min(0).max(1200).optional(),
  warranty_months: z.coerce.number().int().min(0).max(1200).optional(),
  description: z.string().trim().max(1000).optional(),
  imageUrl: z.string().trim().min(1).max(2000).optional(),
  image_url: z.string().trim().min(1).max(2000).optional(),
});
const itemTypeToDatabase = { product: "PRODUCT", part: "PART", accessory: "ACCESSORY" } as const;
const canonicalItemSchema = itemFields.transform(({ warranty_months, image_url, type, ...values }) => ({
  ...values,
  ...(type !== undefined ? { type: itemTypeToDatabase[type] } : {}),
  ...(warranty_months !== undefined ? { warrantyMonths: warranty_months } : {}),
  ...(image_url !== undefined ? { imageUrl: image_url } : {}),
}));
const itemCreateSchema = canonicalItemSchema.pipe(z.object({
  name: z.string().trim().min(1).max(150),
  sku: z.string().trim().min(1).max(80),
  type: z.enum(["PRODUCT", "PART", "ACCESSORY"]).default("PRODUCT"),
  category: z.string().trim().max(80).optional(),
  brand: z.string().trim().max(120).optional(),
  price: z.number().min(0).max(100_000_000).default(0),
  warrantyMonths: z.number().int().min(0).max(1200).default(12),
  description: z.string().trim().max(1000).optional(),
  imageUrl: z.string().trim().url().max(2000).optional(),
}));
const itemUpdateSchema = canonicalItemSchema;
const workerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(5).max(30),
  active: z.boolean().optional(),
});
const unitSchema = z.object({
  code: z.string().trim().min(1).max(100),
  itemId: z.string().min(1),
  status: z.nativeEnum(UnitStatus).default(UnitStatus.IN_STOCK),
});
type AuditedResult<T> = { value: T; entityId?: string; metadata?: Prisma.InputJsonValue };
async function withAudit<T>(
  adminId: string,
  action: string,
  entityType: string,
  mutate: (tx: Prisma.TransactionClient) => Promise<AuditedResult<T>>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const result = await mutate(tx);
    await tx.auditLog.create({
      data: { adminId, action, entityType, entityId: result.entityId, metadata: result.metadata },
    });
    return result.value;
  });
}
const itemTypeToApi = { PRODUCT: "product", PART: "part", ACCESSORY: "accessory" } as const;
function serializeItem<T extends { type: keyof typeof itemTypeToApi; warrantyMonths: number; imageUrl: string | null }>(item: T) {
  return Object.assign({}, item, {
    type: itemTypeToApi[item.type],
    warranty_months: item.warrantyMonths,
    image_url: item.imageUrl,
  });
}
function serializeWorker<T extends { phone: string; active: boolean }>(worker: T) {
  return { ...worker, username: worker.phone, status: worker.active ? "active" : "inactive" };
}
function parsePage(query: unknown) {
  return validate(z.object({
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }), query);
}
function pageResult<T extends { id: string | bigint }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const lastId = hasMore ? data[data.length - 1]?.id : undefined;
  return { data, nextCursor: lastId === undefined ? null : String(lastId), hasMore };
}
function scanCursor(value: string): bigint {
  if (!/^\d+$/.test(value)) {
    throw new HttpError(400, "INVALID_CURSOR", "Cursor must be a numeric ID");
  }
  return BigInt(value);
}
function makeUnitCode(): string {
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const bytes = randomBytes(12);
  const groups = Array.from({ length: 3 }, (_, group) =>
    Array.from({ length: 4 }, (_, index) => alphabet[bytes[group * 4 + index] % alphabet.length]).join(""),
  );
  return `JS-${groups.join("-")}`;
}

api.get("/admin/items", requireAdmin, asyncRoute(async (req, res) => {
  const { cursor, limit } = parsePage(req.query);
  const [rows, stock] = await Promise.all([
    prisma.item.findMany({
      take: limit + 1,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { id: "asc" },
      include: { _count: { select: { units: true } } },
    }),
    prisma.unit.groupBy({ by: ["itemId"], where: { status: UnitStatus.IN_STOCK, active: true }, _count: { _all: true } }),
  ]);
  const stockByItemId = new Map(stock.map((row) => [row.itemId, row._count._all]));
  const page = pageResult(rows, limit);
  success(res, {
    ...page,
    data: page.data.map((item) => Object.assign(serializeItem(item), { stock: stockByItemId.get(item.id) ?? 0 })),
  });
}));
api.post("/admin/items", requireAdmin, asyncRoute(async (req: AuthRequest, res) => {
  const body = validate(itemCreateSchema, req.body);
  const item = await withAudit(req.admin!.id, "ITEM_CREATED", "item", async (tx) => {
    const created = await tx.item.create({ data: body });
    return { value: created, entityId: created.id };
  });
  success(res, serializeItem(item), 201);
}));
const updateItem = asyncRoute(async (req: AuthRequest, res) => {
  const { id } = validate(idParam, req.params);
  const body = validate(itemUpdateSchema, req.body);
  const item = await withAudit(req.admin!.id, "ITEM_UPDATED", "item", async (tx) => {
    const updated = await tx.item.update({ where: { id }, data: body });
    return { value: updated, entityId: updated.id };
  });
  success(res, serializeItem(item));
});
api.patch("/admin/items/:id", requireAdmin, updateItem);
api.put("/admin/items/:id", requireAdmin, updateItem);
api.delete("/admin/items/:id", requireAdmin, asyncRoute(async (req: AuthRequest, res) => {
  const { id } = validate(idParam, req.params);
  const item = await withAudit(req.admin!.id, "ITEM_ARCHIVED", "item", async (tx) => {
    const soldUnits = await tx.unit.count({ where: { itemId: id, status: UnitStatus.SOLD } });
    if (soldUnits) throw new HttpError(409, "ITEM_HAS_SOLD_UNITS", "Items with sold units cannot be deleted");
    const updated = await tx.item.update({ where: { id }, data: { active: false } });
    return { value: updated, entityId: updated.id };
  });
  success(res, serializeItem(item));
}));

api.get("/admin/workers", requireAdmin, asyncRoute(async (req, res) => {
  const { cursor, limit } = parsePage(req.query);
  const rows = await prisma.worker.findMany({
    take: limit + 1,
    ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    orderBy: { id: "asc" },
    include: { devices: { select: { id: true, createdAt: true, expiresAt: true, revokedAt: true } } },
  });
  const page = pageResult(rows, limit);
  success(res, { ...page, data: page.data.map(serializeWorker) });
}));
api.post("/admin/workers", requireAdmin, asyncRoute(async (req: AuthRequest, res) => {
  const parsed = validate(workerSchema, req.body);
  const body = { ...parsed, phone: normalizePhone(parsed.phone), createdById: req.admin!.id };
  const worker = await withAudit(req.admin!.id, "WORKER_CREATED", "worker", async (tx) => {
    const created = await tx.worker.create({ data: body });
    return { value: created, entityId: created.id };
  });
  success(res, serializeWorker(worker), 201);
}));
const updateWorker = asyncRoute(async (req: AuthRequest, res) => {
  const { id } = validate(idParam, req.params);
  const parsed = validate(workerSchema.partial(), req.body);
  const body = { ...parsed, ...(parsed.phone ? { phone: normalizePhone(parsed.phone) } : {}) };
  const worker = await withAudit(req.admin!.id, "WORKER_UPDATED", "worker", async (tx) => {
    const updated = await tx.worker.update({ where: { id }, data: body });
    if (parsed.active === false) {
      await tx.workerDevice.updateMany({ where: { workerId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    return { value: updated, entityId: updated.id };
  });
  success(res, serializeWorker(worker));
});
api.patch("/admin/workers/:id", requireAdmin, updateWorker);
api.put("/admin/workers/:id", requireAdmin, updateWorker);
api.delete("/admin/workers/:id", requireAdmin, asyncRoute(async (req: AuthRequest, res) => {
  const { id } = validate(idParam, req.params);
  const worker = await withAudit(req.admin!.id, "WORKER_DEACTIVATED", "worker", async (tx) => {
    const updated = await tx.worker.update({ where: { id }, data: { active: false } });
    await tx.workerDevice.updateMany({ where: { workerId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    return { value: updated, entityId: updated.id };
  });
  success(res, serializeWorker(worker));
}));
api.delete("/admin/workers/:workerId/devices/:deviceId", requireAdmin, asyncRoute(async (req: AuthRequest, res) => {
  const params = validate(z.object({ workerId: z.string(), deviceId: z.string() }), req.params);
  await withAudit(req.admin!.id, "WORKER_DEVICE_REVOKED", "worker_device", async (tx) => {
    const device = await tx.workerDevice.updateMany({
      where: { id: params.deviceId, workerId: params.workerId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!device.count) throw new HttpError(404, "NOT_FOUND", "Active worker device not found");
    return { value: true, entityId: params.deviceId, metadata: { workerId: params.workerId } };
  });
  success(res, { revoked: true });
}));

api.get("/admin/units", requireAdmin, asyncRoute(async (req, res) => {
  const query = validate(z.object({
    cursor: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).default(50),
    status: z.nativeEnum(UnitStatus).optional(), itemId: z.string().optional(), search: z.string().optional(),
  }), req.query);
  const where = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.itemId ? { itemId: query.itemId } : {}),
    ...(query.search ? { code: { contains: query.search, mode: "insensitive" as const } } : {}),
  };
  const rows = await prisma.unit.findMany({
    where,
    take: query.limit + 1,
    ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
    orderBy: { id: "asc" },
    include: { item: { select: { id: true, name: true, sku: true } } },
  });
  const more = rows.length > query.limit;
  const data = more ? rows.slice(0, query.limit) : rows;
  success(res, { data, nextCursor: more ? data[data.length - 1]?.id ?? null : null, hasMore: more });
}));
api.post("/admin/units", requireAdmin, asyncRoute(async (req: AuthRequest, res) => {
  const body = validate(unitSchema, req.body);
  const unit = await withAudit(req.admin!.id, "UNIT_CREATED", "unit", async (tx) => {
    const created = await tx.unit.create({ data: body });
    return { value: created, entityId: created.id };
  });
  success(res, unit, 201);
}));
api.post("/admin/units/batch", requireAdmin, asyncRoute(async (req: AuthRequest, res) => {
  const { itemId, quantity } = validate(z.object({
    itemId: z.string().min(1),
    quantity: z.coerce.number().int().min(1).max(500),
  }), req.body);
  let created: Awaited<ReturnType<typeof prisma.unit.createManyAndReturn>> = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const codes = new Set<string>();
    while (codes.size < quantity) codes.add(makeUnitCode());
    try {
      created = await prisma.$transaction(async (tx) => {
        const units = await tx.unit.createManyAndReturn({
          data: [...codes].map((code) => ({ code, itemId, status: UnitStatus.IN_STOCK })),
        });
        await tx.auditLog.create({
          data: {
            adminId: req.admin!.id,
            action: "UNIT_BATCH_CREATED",
            entityType: "unit_batch",
            metadata: { itemId, quantity, codes: [...codes] },
          },
        });
        return units;
      });
      break;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2002" || attempt === 3) throw error;
    }
  }
  success(res, { data: created, count: created.length }, 201);
}));
const updateUnit = asyncRoute(async (req: AuthRequest, res) => {
  const { id } = validate(idParam, req.params);
  const body = validate(unitSchema.partial(), req.body);
  const unit = await withAudit(req.admin!.id, "UNIT_UPDATED", "unit", async (tx) => {
    const updated = await tx.unit.update({ where: { id }, data: body });
    return { value: updated, entityId: updated.id };
  });
  success(res, unit);
});
api.patch("/admin/units/:id", requireAdmin, updateUnit);
api.put("/admin/units/:id", requireAdmin, updateUnit);
api.delete("/admin/units/:id", requireAdmin, asyncRoute(async (req: AuthRequest, res) => {
  const { id } = validate(idParam, req.params);
  const unit = await withAudit(req.admin!.id, "UNIT_ARCHIVED", "unit", async (tx) => {
    const existing = await tx.unit.findUniqueOrThrow({ where: { id } });
    if (existing.status !== UnitStatus.IN_STOCK) {
      throw new HttpError(409, "UNIT_NOT_IN_STOCK", "Only in-stock units can be deleted");
    }
    const updated = await tx.unit.update({ where: { id }, data: { active: false } });
    return { value: updated, entityId: updated.id };
  });
  success(res, unit);
}));

api.get("/admin/claims", requireAdmin, asyncRoute(async (req, res) => {
  const { status, cursor, limit } = validate(z.object({
    status: z.enum(["OPEN", "RESOLVED"]).optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }), req.query);
  const rows = await prisma.claim.findMany({
    where: status ? { status } : {},
    take: limit + 1,
    ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    orderBy: { id: "desc" },
    include: { unit: { include: { item: true } }, worker: { select: { id: true, name: true } } },
  });
  success(res, pageResult(rows, limit));
}));
api.patch("/admin/claims/:id/resolve", requireAdmin, asyncRoute(async (req: AuthRequest, res) => {
  const { id } = validate(idParam, req.params);
  const claim = await withAudit(req.admin!.id, "CLAIM_RESOLVED", "claim", async (tx) => {
    const updated = await tx.claim.update({
      where: { id },
      data: { status: "RESOLVED", resolvedAt: new Date(), resolvedById: req.admin!.id },
    });
    return { value: updated, entityId: id };
  });
  success(res, claim);
}));

const salesQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  workerId: z.string().optional(),
  code: z.string().optional(),
});
const saleWhere = (query: z.infer<typeof salesQuerySchema>) => ({
  action: ScanAction.SELL,
  success: true,
  ...(query.workerId ? { workerId: query.workerId } : {}),
  ...(query.from || query.to ? { occurredAt: {
    ...(query.from ? { gte: query.from } : {}),
    ...(query.to ? { lte: query.to } : {}),
  } } : {}),
  ...(query.code ? { unit: { is: { code: query.code } } } : {}),
});
function salesRow(log: {
  id: string | bigint;
  occurredAt: Date;
  amount: Prisma.Decimal | null;
  customerName: string | null;
  customerPhone: string | null;
  customerAddress: string | null;
  worker: { id: string; name: string } | null;
  unit: { id: string; code: string; item: { id: string; name: string; sku: string; price: Prisma.Decimal } } | null;
}) {
  return {
    id: String(log.id),
    date: log.occurredAt,
    occurredAt: log.occurredAt,
    unitId: log.unit?.id ?? null,
    code: log.unit?.code ?? null,
    itemId: log.unit?.item.id ?? null,
    itemName: log.unit?.item.name ?? null,
    sku: log.unit?.item.sku ?? null,
    workerId: log.worker?.id ?? null,
    workerName: log.worker?.name ?? "Unknown worker",
    quantity: 1,
    amount: Number(log.amount ?? log.unit?.item.price ?? 0),
    customerName: log.customerName,
    customerPhone: log.customerPhone,
    customerAddress: log.customerAddress,
  };
}
api.get("/admin/sales", requireAdmin, asyncRoute(async (req, res) => {
  const query = validate(salesQuerySchema, req.query);
  const where: Record<string, unknown> = saleWhere(query);
  if (query.cursor) {
    const cursor = await prisma.scanLog.findUnique({
      where: { id: scanCursor(query.cursor) },
      select: { id: true, occurredAt: true },
    });
    if (!cursor) throw new HttpError(400, "INVALID_CURSOR", "Sales cursor does not exist");
    where.AND = [{ OR: [
      { occurredAt: { lt: cursor.occurredAt } },
      { occurredAt: cursor.occurredAt, id: { lt: cursor.id } },
    ] }];
  }
  const rows = await prisma.scanLog.findMany({
    where: where as never,
    take: query.limit + 1,
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    include: {
      unit: { include: { item: { select: { id: true, name: true, sku: true, price: true } } } },
      worker: { select: { id: true, name: true } },
    },
  });
  const page = pageResult(rows, query.limit);
  success(res, { ...page, data: page.data.map(salesRow) });
}));

const adminSaleSchema = z.object({
  itemId: z.string().min(1),
  workerId: z.string().min(1),
  quantity: z.coerce.number().int().min(1).max(500),
  amount: z.coerce.number().min(0).max(100_000_000),
  customerName: z.string().trim().min(1).max(150),
  customerPhone: z.string().trim().min(5).max(30).transform(normalizePhone),
  customerAddress: z.string().trim().min(1).max(500),
});
function addWarrantyMonths(date: Date, months: number): Date {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}
api.post("/admin/sales", requireAdmin, asyncRoute(async (req: AuthRequest, res) => {
  const input = validate(adminSaleSchema, req.body);
  const saleBatchId = randomUUID();
  const sale = await withAudit(req.admin!.id, "SALE_RECORDED", "sale", async (tx) => {
    const [item, worker, units] = await Promise.all([
      tx.item.findFirst({ where: { id: input.itemId, active: true } }),
      tx.worker.findFirst({ where: { id: input.workerId, active: true } }),
      tx.unit.findMany({
        where: { itemId: input.itemId, status: UnitStatus.IN_STOCK, active: true },
        take: input.quantity,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    ]);
    if (!item) throw new HttpError(404, "ITEM_NOT_FOUND", "Active item not found");
    if (!worker) throw new HttpError(404, "WORKER_NOT_FOUND", "Active worker not found");
    if (units.length < input.quantity) throw new HttpError(409, "INSUFFICIENT_STOCK", "Not enough in-stock units");
    const unitIds = units.map((unit) => unit.id);
    const updated = await tx.unit.updateMany({
      where: { id: { in: unitIds }, status: UnitStatus.IN_STOCK, active: true },
      data: {
        status: UnitStatus.SOLD,
        soldAt: new Date(),
        warrantyExpiresAt: addWarrantyMonths(new Date(), item.warrantyMonths),
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        customerAddress: input.customerAddress,
      },
    });
    if (updated.count !== input.quantity) throw new HttpError(409, "INVENTORY_CHANGED", "Inventory changed while recording the sale; retry");
    const totalCents = Math.round(input.amount * 100);
    const baseCents = Math.floor(totalCents / input.quantity);
    const remainder = totalCents % input.quantity;
    await tx.scanLog.createMany({
      data: units.map((unit, index) => ({
        workerId: worker.id,
        unitId: unit.id,
        action: ScanAction.SELL,
        success: true,
        message: "Admin sale recorded",
        occurredAt: new Date(),
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        customerAddress: input.customerAddress,
        amount: new Prisma.Decimal(((baseCents + (index < remainder ? 1 : 0)) / 100).toFixed(2)),
        saleBatchId,
      })),
    });
    return {
      value: { saleBatchId, quantity: input.quantity, amount: input.amount },
      entityId: saleBatchId,
      metadata: { itemId: item.id, workerId: worker.id, quantity: input.quantity },
    };
  });
  success(res, sale, 201);
}));

const exportSales = asyncRoute(async (req: AuthRequest, res) => {
  const query = validate(z.object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    workerId: z.string().optional(),
    code: z.string().optional(),
  }), req.query);
  const where = saleWhere({ ...query, limit: 100, cursor: undefined });
  const cell = (value: unknown) => {
    const raw = String(value ?? "");
    const safe = /^[\t\r ]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  res.status(200);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="sales-export.csv"');
  res.write(["date", "unitCode", "item", "sku", "quantity", "amount", "customerName", "customerPhone", "customerAddress", "worker"].map(cell).join(",") + "\r\n");
  try {
    let cursor: string | undefined;
    while (true) {
      const rows = await prisma.scanLog.findMany({
        where,
        take: 500,
        ...(cursor ? { skip: 1, cursor: { id: scanCursor(cursor) } } : {}),
        orderBy: { id: "asc" },
        include: {
          unit: { include: { item: { select: { name: true, sku: true, price: true } } } },
          worker: { select: { id: true, name: true } },
        },
      });
      for (const log of rows) {
        const row = salesRow({
          ...log,
          unit: log.unit ? { ...log.unit, item: { ...log.unit.item, id: log.unit.itemId, price: log.unit.item.price } } : null,
        });
        const cells = [
          log.occurredAt.toISOString(), row.code, row.itemName, row.sku, 1, row.amount,
          row.customerName, row.customerPhone, row.customerAddress, log.worker?.name ?? "Unknown worker",
        ];
        if (!res.write(cells.map(cell).join(",") + "\r\n")) await once(res, "drain");
      }
      if (rows.length < 500) break;
        cursor = String(rows[rows.length - 1].id);
    }
    res.end();
  } catch (error) {
    res.destroy(error as Error);
  }
});
api.get("/admin/sales/export.csv", requireAdmin, exportSales);
api.get("/admin/sales.csv", requireAdmin, exportSales);

api.get("/admin/warranty/expiring", requireAdmin, asyncRoute(async (req, res) => {
  const { days, cursor, limit } = validate(z.object({
    days: z.coerce.number().int().min(0).max(3650).default(30),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }), req.query);
  const now = new Date();
  const until = new Date(now.getTime() + days * 86_400_000);
  const units = await prisma.unit.findMany({
    where: { status: UnitStatus.SOLD, warrantyExpiresAt: { gte: now, lte: until } },
    take: limit + 1,
    ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    orderBy: [{ warrantyExpiresAt: "asc" }, { id: "asc" }],
    include: { item: { select: { name: true, sku: true } } },
  });
  success(res, pageResult(units, limit));
}));

api.get("/admin/audit-logs", requireAdmin, asyncRoute(async (req, res) => {
  const { limit, cursor } = validate(z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().optional(),
  }), req.query);
  const logs = await prisma.auditLog.findMany({
    take: limit + 1,
    ...(cursor ? { skip: 1, cursor: { id: scanCursor(cursor) } } : {}),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const more = logs.length > limit;
  const data = more ? logs.slice(0, limit) : logs;
  success(res, { data, nextCursor: more ? String(data[data.length - 1]?.id) : null, hasMore: more });
}));

api.get("/worker/me", requireWorker, asyncRoute(async (req: AuthRequest, res) => {
  success(res, { id: req.worker!.id, name: req.worker!.name, phone: req.worker!.phone });
}));

app.use("/api", api);
app.use((_req, _res, next) => next(new HttpError(404, "NOT_FOUND", "Endpoint not found")));
app.use(errorHandler);

export default app;
