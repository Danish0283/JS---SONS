import { randomUUID } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET ??= "integration-test-secret-value-with-32-characters";
process.env.ADMIN_SESSION_DAYS ??= "7";
process.env.COOKIE_SECURE ??= "false";

const request = require("supertest") as typeof import("supertest");
const { default: app } = require("../app") as { default: import("express").Express };
const { prisma } = require("../db") as typeof import("../db");
const { hashPassword } = require("../security") as typeof import("../security");
const { hashToken } = require("../security") as typeof import("../security");
const { normalizePhone } = require("../phones") as typeof import("../phones");

test("health endpoint returns the standard success envelope", async () => {
  const response = await request(app).get("/health");
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { success: true, data: { status: "ok" } });
});

test("malformed login requests return the standard validation error", async () => {
  const response = await request(app).post("/api/admin/login").send({});
  assert.equal(response.status, 400);
  assert.equal(response.body.success, false);
  assert.equal(response.body.error.code, "VALIDATION_ERROR");
});

test("worker phone normalization uses the Indian E.164 prefix for national numbers", () => {
  assert.equal(normalizePhone("98765 43210"), "+919876543210");
  assert.equal(normalizePhone("+91 98765-43210"), "+919876543210");
});

test("admin login, worker login, device revoke, and sell scan log", {
  skip: !process.env.DATABASE_URL,
}, async (t) => {
  await prisma.$connect();
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const phoneDigits = [...suffix].map((character) => String(parseInt(character, 16) % 10)).join("").slice(0, 10).padEnd(10, "0");
  const wrongPhoneDigits = `${phoneDigits.slice(0, -1)}${phoneDigits.endsWith("0") ? "1" : "0"}`;
  const username = `test-admin-${suffix}`;
  const phone = `+91${phoneDigits}`;
  const itemSku = `TEST-${suffix}`;
  const admin = await prisma.admin.create({ data: { username, passwordHash: await hashPassword("test-password") } });
  const worker = await prisma.worker.create({ data: { name: `Worker ${suffix}`, phone } });
  const item = await prisma.item.create({ data: { name: `Test item ${suffix}`, sku: itemSku } });
  const [revokeUnit, saleUnit, failureUnit, returnedUnit, defectiveUnit, replacementUnit] = await Promise.all([
    prisma.unit.create({ data: { code: `REVOKE-${suffix}`, itemId: item.id } }),
    prisma.unit.create({ data: { code: `SALE-${suffix}`, itemId: item.id } }),
    prisma.unit.create({ data: { code: `FAIL-${suffix}`, itemId: item.id } }),
    prisma.unit.create({ data: { code: `RETURNED-${suffix}`, itemId: item.id, status: "RETURNED" } }),
    prisma.unit.create({
      data: {
        code: `DEFECT-${suffix}`, itemId: item.id, status: "DEFECTIVE",
        customerName: "Original Customer", customerPhone: phone, customerAddress: "Original address",
      },
    }),
    prisma.unit.create({ data: { code: `NEW-${suffix}`, itemId: item.id } }),
  ]);
  const openClaim = await prisma.claim.create({ data: { unitId: defectiveUnit.id, workerId: worker.id } });
  try {
    await t.test("admin login sets an HTTP-only session cookie", async () => {
      const response = await request(app).post("/api/admin/login").send({ username, password: "test-password" });
      assert.equal(response.status, 200);
      assert.equal(response.body.success, true);
      const cookie = (response.headers["set-cookie"] as string[]).find((value) => value.startsWith("admin_session="));
      assert.ok(cookie);
      assert.match(cookie!, /HttpOnly/i);
    });

    await t.test("worker login rejects a mismatched name or phone", async () => {
      const wrongName = await request(app).post("/api/worker/login").send({
        name: `${worker.name} wrong`,
        phone: phoneDigits,
      });
      assert.equal(wrongName.status, 401);
      assert.equal(wrongName.body.error.code, "INVALID_CREDENTIALS");

      const wrongPhone = await request(app).post("/api/worker/login").send({
        name: worker.name,
        phone: wrongPhoneDigits,
      });
      assert.equal(wrongPhone.status, 401);
      assert.equal(wrongPhone.body.error.code, "INVALID_CREDENTIALS");
    });

    await t.test("worker login issues a device cookie", async () => {
      const response = await request(app).post("/api/worker/login").send({ name: worker.name, phone: phoneDigits });
      assert.equal(response.status, 200);
      const cookie = (response.headers["set-cookie"] as string[]).find((value) => value.startsWith("worker_device="));
      assert.ok(cookie);
      assert.match(cookie!, /HttpOnly/i);
      assert.match(cookie!, /Max-Age=2592000/i);
      assert.ok((await prisma.worker.findUniqueOrThrow({ where: { id: worker.id } })).lastLoginAt);
    });

    await t.test("revoked devices cannot make subsequent requests", async () => {
      const login = await request(app).post("/api/worker/login").send({ name: worker.name, phone: phoneDigits });
      const workerCookie = (login.headers["set-cookie"] as string[]).find((value) => value.startsWith("worker_device="))!.split(";")[0];
      const adminLogin = await request(app).post("/api/admin/login").send({ username, password: "test-password" });
      const adminCookie = (adminLogin.headers["set-cookie"] as string[]).find((value) => value.startsWith("admin_session="))!.split(";")[0];
      const cookieToken = workerCookie.slice("worker_device=".length);
      const device = await prisma.workerDevice.findUniqueOrThrow({ where: { tokenHash: hashToken(cookieToken) } });
      const response = await request(app)
        .delete(`/api/admin/workers/${worker.id}/devices/${device.id}`)
        .set("Cookie", adminCookie);
      assert.equal(response.status, 200);
      const blocked = await request(app).get("/api/worker/me").set("Cookie", workerCookie);
      assert.equal(blocked.status, 401);
      assert.equal(blocked.body.error.code, "DEVICE_REVOKED");
    });

    await t.test("selling writes the scan log in the inventory transaction", async () => {
      const login = await request(app).post("/api/worker/login").send({ name: worker.name, phone: phoneDigits });
      const workerCookie = (login.headers["set-cookie"] as string[]).find((value) => value.startsWith("worker_device="))!.split(";")[0];
      const occurredAt = new Date(Date.now() - 60_000).toISOString();
      const response = await request(app).post("/api/worker/scan").set("Cookie", workerCookie).send({
        code: saleUnit.code,
        action: "sell",
        clientEventId: `event-${suffix}`,
        occurredAt,
        customer: { name: "Test Customer", phone: "+15551234567", address: "Test address" },
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.data.success, true);
      const log = await prisma.scanLog.findUniqueOrThrow({
        where: { workerId_clientEventId: { workerId: worker.id, clientEventId: `event-${suffix}` } },
      });
      assert.equal(log.success, true);
      assert.equal(log.occurredAt.toISOString(), occurredAt);
      assert.equal(log.unitId, saleUnit.id);
      assert.equal((await prisma.unit.findUniqueOrThrow({ where: { id: saleUnit.id } })).status, "SOLD");
      const retry = await request(app).post("/api/worker/scan").set("Cookie", workerCookie).send({
        code: saleUnit.code, action: "sell", clientEventId: `event-${suffix}`,
        customer: { name: "Test Customer", phone: "+15551234567", address: "Test address" },
      });
      assert.equal(retry.status, 200);
      assert.equal(retry.body.data.duplicate, true);

      const unitAfterFirstSale = await prisma.unit.findUniqueOrThrow({ where: { id: saleUnit.id } });
      const repeat = await request(app).post("/api/worker/scan").set("Cookie", workerCookie).send({
        code: saleUnit.code,
        action: "sell",
        clientEventId: `repeat-${suffix}`,
        occurredAt: new Date(Date.now()).toISOString(),
        customer: { name: "Second Sale", phone: "+15557654321", address: "Second address" },
      });
      assert.equal(repeat.status, 422);
      assert.equal(repeat.body.error.code, "SCAN_REJECTED");
      const unitAfterRepeat = await prisma.unit.findUniqueOrThrow({ where: { id: saleUnit.id } });
      assert.equal(unitAfterRepeat.soldAt?.toISOString(), unitAfterFirstSale.soldAt?.toISOString());
      assert.equal(unitAfterRepeat.warrantyExpiresAt?.toISOString(), unitAfterFirstSale.warrantyExpiresAt?.toISOString());
      assert.equal(unitAfterRepeat.customerName, "Test Customer");
    });

    await t.test("business-rule failures are logged and returned per action", async () => {
      const login = await request(app).post("/api/worker/login").send({ name: worker.name, phone: phoneDigits });
      const workerCookie = (login.headers["set-cookie"] as string[]).find((value) => value.startsWith("worker_device="))!.split(";")[0];
      const eventId = `failure-${suffix}`;
      const response = await request(app).post("/api/worker/scan").set("Cookie", workerCookie).send({
        code: failureUnit.code, action: "sell", clientEventId: eventId,
      });
      assert.equal(response.status, 422);
      assert.equal(response.body.success, false);
      const log = await prisma.scanLog.findUniqueOrThrow({
        where: { workerId_clientEventId: { workerId: worker.id, clientEventId: eventId } },
      });
      assert.equal(log.success, false);
      assert.equal(log.unitId, failureUnit.id);
    });

    await t.test("check is read-only and returned units alone can be restocked", async () => {
      const login = await request(app).post("/api/worker/login").send({ name: worker.name, phone: phoneDigits });
      const workerCookie = (login.headers["set-cookie"] as string[]).find((value) => value.startsWith("worker_device="))!.split(";")[0];
      const check = await request(app).post("/api/worker/scan").set("Cookie", workerCookie).send({
        code: revokeUnit.code, action: "check", clientEventId: `check-${suffix}`,
      });
      assert.equal(check.status, 200);
      assert.equal(check.body.data.unit.status, "IN_STOCK");
      assert.equal((await prisma.unit.findUniqueOrThrow({ where: { id: revokeUnit.id } })).status, "IN_STOCK");
      assert.equal((await prisma.scanLog.findUniqueOrThrow({
        where: { workerId_clientEventId: { workerId: worker.id, clientEventId: `check-${suffix}` } },
      })).success, true);

      const invalid = await request(app).post("/api/worker/scan").set("Cookie", workerCookie).send({
        code: revokeUnit.code, action: "restock", clientEventId: `restock-invalid-${suffix}`,
      });
      assert.equal(invalid.status, 422);
      assert.equal((await prisma.scanLog.findUniqueOrThrow({
        where: { workerId_clientEventId: { workerId: worker.id, clientEventId: `restock-invalid-${suffix}` } },
      })).success, false);

      const restock = await request(app).post("/api/worker/scan").set("Cookie", workerCookie).send({
        code: returnedUnit.code, action: "restock", clientEventId: `restock-${suffix}`,
      });
      assert.equal(restock.status, 200);
      assert.equal((await prisma.unit.findUniqueOrThrow({ where: { id: returnedUnit.id } })).status, "IN_STOCK");
    });

    await t.test("replacement follows the worker UI code semantics", async () => {
      const login = await request(app).post("/api/worker/login").send({ name: worker.name, phone: phoneDigits });
      const workerCookie = (login.headers["set-cookie"] as string[]).find((value) => value.startsWith("worker_device="))!.split(";")[0];
      const response = await request(app).post("/api/worker/scan").set("Cookie", workerCookie).send({
        code: defectiveUnit.code,
        replacementForCode: replacementUnit.code,
        action: "replace",
        clientEventId: `replace-${suffix}`,
      });
      assert.equal(response.status, 200);
      assert.equal((await prisma.unit.findUniqueOrThrow({ where: { id: defectiveUnit.id } })).status, "RETURNED");
      const replacement = await prisma.unit.findUniqueOrThrow({ where: { id: replacementUnit.id } });
      assert.equal(replacement.status, "SOLD");
      assert.equal(replacement.replacementOfId, defectiveUnit.id);
      assert.equal((await prisma.claim.findUniqueOrThrow({ where: { id: openClaim.id } })).status, "RESOLVED");
    });

    await t.test("public verification is logged without a worker association", async () => {
      const response = await request(app).get(`/api/public/verify/${revokeUnit.code}`);
      assert.equal(response.status, 200);
      assert.equal(response.body.data.status, "IN_STOCK");
      const log = await prisma.scanLog.findFirstOrThrow({
        where: { unitId: revokeUnit.id, action: "PUBLIC_VERIFY" },
      });
      assert.equal(log.workerId, null);
      assert.equal(log.success, true);
    });

    await t.test("admin password change requires the current password and is audited", async () => {
      const login = await request(app).post("/api/admin/login").send({ username, password: "test-password" });
      const adminCookie = (login.headers["set-cookie"] as string[]).find((value) => value.startsWith("admin_session="))!.split(";")[0];
      const invalid = await request(app).patch("/api/admin/password").set("Cookie", adminCookie).send({
        currentPassword: "wrong-password",
        newPassword: "updated-test-password-123",
      });
      assert.equal(invalid.status, 401);

      const changed = await request(app).patch("/api/admin/password").set("Cookie", adminCookie).send({
        currentPassword: "test-password",
        newPassword: "updated-test-password-123",
      });
      assert.equal(changed.status, 200);
      assert.equal(changed.body.data.changed, true);
      assert.equal((await request(app).post("/api/admin/login").send({ username, password: "test-password" })).status, 401);
      assert.equal((await request(app).post("/api/admin/login").send({ username, password: "updated-test-password-123" })).status, 200);
      assert.equal(await prisma.auditLog.count({ where: { adminId: admin.id, action: "ADMIN_PASSWORD_CHANGED" } }), 1);
    });
  } finally {
    await prisma.scanLog.deleteMany({ where: { workerId: worker.id } });
    await prisma.claim.deleteMany({ where: { workerId: worker.id } });
    await prisma.workerDevice.deleteMany({ where: { workerId: worker.id } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ adminId: admin.id }, { workerId: worker.id }] } });
    await prisma.unit.deleteMany({ where: { id: { in: [revokeUnit.id, saleUnit.id, failureUnit.id, returnedUnit.id, defectiveUnit.id, replacementUnit.id] } } });
    await prisma.item.delete({ where: { id: item.id } });
    await prisma.worker.delete({ where: { id: worker.id } });
    await prisma.admin.delete({ where: { id: admin.id } });
    await prisma.$disconnect();
  }
});
