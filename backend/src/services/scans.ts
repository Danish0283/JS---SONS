import { Prisma, ScanAction, UnitStatus } from "@prisma/client";
import { prisma } from "../db";

export interface ScanInput {
  code: string;
  action: ScanAction;
  latitude?: number;
  longitude?: number;
  clientEventId?: string;
  occurredAt?: Date;
  note?: string;
  customer?: { name: string; phone: string; address: string };
  replacementForCode?: string;
  deviceInfo?: string;
  ip?: string;
}

export interface ScanResult {
  id: string;
  success: boolean;
  message: string;
  duplicate?: boolean;
  unit?: unknown;
}

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export async function performScan(workerId: string, input: ScanInput, attempt = 0): Promise<ScanResult> {
  if (input.clientEventId) {
    const existing = await prisma.scanLog.findUnique({
      where: { workerId_clientEventId: { workerId, clientEventId: input.clientEventId } },
    });
    if (existing) return { id: existing.id.toString(), success: existing.success, message: existing.message, duplicate: true };
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const eventTime = input.occurredAt ?? new Date();
      const unit = await tx.unit.findFirst({ where: { code: input.code, active: true } });
      let success = false;
      let message = "Unit not found";
      let relatedUnitId: string | null = null;
      let scanUnitId: string | null = unit?.id ?? null;
      let outputUnit: unknown;
      let saleAmount: Prisma.Decimal | undefined;
      let customer = input.customer;

      if (unit) {
        switch (input.action) {
          case ScanAction.CHECK:
            success = true;
            message = `Unit status: ${unit.status}`;
            const checkedItem = await tx.item.findUniqueOrThrow({ where: { id: unit.itemId } });
            outputUnit = {
              id: unit.id,
              code: unit.code,
              status: unit.status,
              warrantyExpiresAt: unit.warrantyExpiresAt,
              item: {
                id: checkedItem.id,
                name: checkedItem.name,
                type: checkedItem.type.toLowerCase(),
                brand: checkedItem.brand,
                warrantyMonths: checkedItem.warrantyMonths,
              },
            };
            break;
          case ScanAction.SELL:
            const successfulSale = await tx.scanLog.findFirst({
              where: { unitId: unit.id, action: ScanAction.SELL, success: true },
              select: { id: true },
            });
            if (successfulSale || unit.soldAt) {
              message = "This QR unit has already been sold; a unit can be sold only once";
            } else if (unit.status !== UnitStatus.IN_STOCK) {
              message = `Cannot sell a unit with status ${unit.status}`;
            } else if (!customer) {
              message = "Customer name, phone, and address are required for a sale";
            } else {
              const item = await tx.item.findUniqueOrThrow({ where: { id: unit.itemId } });
              const warrantyExpiresAt = addMonths(eventTime, item.warrantyMonths);
              saleAmount = item.price;
              outputUnit = await tx.unit.update({
                where: { id: unit.id },
                data: {
                  status: UnitStatus.SOLD,
                  soldAt: eventTime,
                  warrantyExpiresAt,
                  customerName: customer.name,
                  customerPhone: customer.phone,
                  customerAddress: customer.address,
                },
              });
              success = true;
              message = "Sale recorded";
            }
            break;
          case ScanAction.CLAIM: {
            if (unit.status !== UnitStatus.SOLD) {
              message = "Only sold units can be claimed";
            } else {
              await tx.unit.update({ where: { id: unit.id }, data: { status: UnitStatus.DEFECTIVE } });
              await tx.claim.create({
                data: { unitId: unit.id, workerId, note: input.note },
              });
              success = true;
              message = "Claim opened; unit marked defective";
              outputUnit = { id: unit.id, code: unit.code, status: UnitStatus.DEFECTIVE };
            }
            break;
          }
          case ScanAction.REPLACE: {
            if (!input.replacementForCode) {
              message = "replacementForCode must contain the in-stock replacement unit code";
              break;
            }
            const replacementUnit = await tx.unit.findFirst({
              where: { code: input.replacementForCode, active: true },
            });
            if (!replacementUnit) {
              message = "Replacement unit not found";
              break;
            }
            relatedUnitId = replacementUnit.id;
            if (unit.id === replacementUnit.id) {
              message = "Replacement unit must differ from the defective unit";
            } else if (unit.status !== UnitStatus.DEFECTIVE) {
              message = `Original unit must be defective (current status: ${unit.status})`;
            } else if (replacementUnit.status !== UnitStatus.IN_STOCK) {
              message = `Replacement unit must be in stock (current status: ${replacementUnit.status})`;
            } else {
              const openClaim = await tx.claim.findFirst({ where: { unitId: unit.id, status: "OPEN" } });
              if (!openClaim) {
                message = "Original unit has no open claim";
              } else {
                customer ??= unit.customerName && unit.customerPhone && unit.customerAddress
                  ? { name: unit.customerName, phone: unit.customerPhone, address: unit.customerAddress }
                  : undefined;
                if (!customer) {
                  message = "Customer details are required when the original sale has no customer record";
                  break;
                }
                const item = await tx.item.findUniqueOrThrow({ where: { id: replacementUnit.itemId } });
                const warrantyExpiresAt = addMonths(eventTime, item.warrantyMonths);
                const replacement = await tx.unit.update({
                  where: { id: replacementUnit.id },
                  data: {
                    status: UnitStatus.SOLD,
                    replacementOfId: unit.id,
                    soldAt: eventTime,
                    warrantyExpiresAt,
                    customerName: customer.name,
                    customerPhone: customer.phone,
                    customerAddress: customer.address,
                  },
                });
                await tx.unit.update({ where: { id: unit.id }, data: { status: UnitStatus.RETURNED } });
                await tx.claim.update({ where: { id: openClaim.id }, data: { status: "RESOLVED", resolvedAt: new Date() } });
                success = true;
                message = "Replacement recorded; original unit returned and claim resolved";
                outputUnit = replacement;
              }
            }
            break;
          }
          case ScanAction.RETURN:
            if (unit.status !== UnitStatus.SOLD && unit.status !== UnitStatus.DEFECTIVE) {
              message = `Cannot return a unit with status ${unit.status}`;
            } else {
              outputUnit = await tx.unit.update({ where: { id: unit.id }, data: { status: UnitStatus.RETURNED } });
              success = true;
              message = "Unit returned";
            }
            break;
          case ScanAction.RESTOCK:
            if (unit.status !== UnitStatus.RETURNED) {
              message = `Only returned units can be restocked (current status: ${unit.status})`;
            } else {
              outputUnit = await tx.unit.update({ where: { id: unit.id }, data: { status: UnitStatus.IN_STOCK } });
              success = true;
              message = "Returned unit restocked";
            }
            break;
        }
      }

      const log = await tx.scanLog.create({
        data: {
          workerId,
          unitId: scanUnitId,
          relatedUnitId,
          clientEventId: input.clientEventId,
          action: input.action,
          success,
          message,
          note: input.note,
          deviceInfo: input.deviceInfo,
          ip: input.ip,
          latitude: input.latitude,
          longitude: input.longitude,
          occurredAt: eventTime,
          customerName: customer?.name,
          customerPhone: customer?.phone,
          customerAddress: customer?.address,
          amount: saleAmount,
        },
      });
      await tx.auditLog.create({
        data: {
          workerId,
          action: `SCAN_${input.action}`,
          entityType: "scan",
          entityId: log.id.toString(),
          metadata: { code: input.code, success, clientEventId: input.clientEventId ?? null } as Prisma.InputJsonValue,
        },
      });
      return { id: log.id.toString(), success, message, ...(outputUnit ? { unit: outputUnit } : {}) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if ((error as { code?: string }).code === "P2034" && attempt < 3) {
      return performScan(workerId, input, attempt + 1);
    }
    if (input.clientEventId && (error as { code?: string }).code === "P2002") {
      const existing = await prisma.scanLog.findUnique({
        where: { workerId_clientEventId: { workerId, clientEventId: input.clientEventId } },
      });
      if (existing) return { id: existing.id.toString(), success: existing.success, message: existing.message, duplicate: true };
    }
    throw error;
  }
}
