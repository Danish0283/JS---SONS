import type { Admin, Worker } from "@prisma/client";
import type { Request } from "express";

declare global {
  namespace Express {
    interface Request {
      admin?: Admin;
      worker?: Worker;
      workerDeviceId?: string;
    }
  }
}

export type AuthRequest = Request;
