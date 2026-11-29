import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { env } from "./settings";

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(`${env.sessionSecret}:${token}`).digest("hex");
}

export const hashPassword = (password: string): Promise<string> => bcrypt.hash(password, 12);
export const verifyPassword = (password: string, hash: string): Promise<boolean> => bcrypt.compare(password, hash);
