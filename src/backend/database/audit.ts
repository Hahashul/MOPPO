import { Prisma } from "@prisma/client";

export type AuditAction = "CREATE" | "UPDATE" | "ACTIVATE" | "ARCHIVE" | "DELETE";

type Tx = {
  auditLog: {
    create(args: {
      data: Prisma.AuditLogUncheckedCreateInput;
    }): Promise<unknown>;
  };
};

/**
 * Appends one audit row. Call it inside the same transaction as the write it
 * records, once per mutating action; a no-op action writes nothing.
 * `tx` comes from db(companyId).$transaction, so companyId is passed explicitly.
 */
export async function writeAudit(
  tx: Tx,
  input: {
    companyId: string;
    userId: string | null;
    entity: string;
    entityId: string;
    action: AuditAction;
    oldValue?: Prisma.InputJsonValue;
    newValue?: Prisma.InputJsonValue;
  }
) {
  await tx.auditLog.create({
    data: {
      companyId: input.companyId,
      userId: input.userId,
      entity: input.entity,
      entityId: input.entityId,
      action: input.action,
      ...(input.oldValue === undefined ? {} : { oldValue: input.oldValue }),
      ...(input.newValue === undefined ? {} : { newValue: input.newValue }),
    },
  });
}
