import type { NextFunction, Request, Response } from "express";
import { prisma } from "../db";
import { HttpError } from "../http";
import { hashToken } from "../security";

export async function requireAdmin(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.admin_session as string | undefined;
    if (!token) throw new HttpError(401, "UNAUTHENTICATED", "Admin login required");
    const session = await prisma.adminSession.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { admin: true },
    });
    if (!session || session.expiresAt <= new Date() || !session.admin.active) {
      throw new HttpError(401, "UNAUTHENTICATED", "Admin session is invalid or expired");
    }
    req.admin = session.admin;
    next();
  } catch (error) {
    next(error);
  }
}

export async function requireWorker(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.worker_device as string | undefined;
    if (!token) throw new HttpError(401, "UNAUTHENTICATED", "Worker device login required");
    const device = await prisma.workerDevice.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { worker: true },
    });
    if (!device || device.revokedAt || device.expiresAt <= new Date() || !device.worker.active) {
      throw new HttpError(401, "DEVICE_REVOKED", "Worker device is invalid, revoked, or expired");
    }
    if (!device.lastSeenAt || Date.now() - device.lastSeenAt.getTime() >= 5 * 60_000) {
      await prisma.workerDevice.update({
        where: { id: device.id },
        data: { lastSeenAt: new Date() },
      });
    }
    req.worker = device.worker;
    req.workerDeviceId = device.id;
    next();
  } catch (error) {
    next(error);
  }
}
