import { Prisma } from "@prisma/client";
import { db } from "./db";

export type AuditAction = "CREATE" | "UPDATE" | "ACTIVATE" | "ARCHIVE" | "DELETE" | "RECEIVE" | "CANCEL" | "DISCARD" | "DEACTIVATE" | "COMPLETE" | "ISSUE" | "AMEND" | "RECORD" | "ALLOCATE" | "UNALLOCATE" | "LINK" | "JOIN" | "RESTORE";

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

export type RecordActivity = {
  id: string;
  action: string;
  oldValue: unknown;
  newValue: unknown;
  createdAt: Date;
  userName: string | null;
};

/**
 * The latest audit rows for one record, newest first, for a record's
 * "Recent activity" card. Entity names match what writeAudit writes. Names come
 * from one batched User lookup; the ids are taken from this company's own rows,
 * and a deleted user shows as null.
 */
export async function listRecordActivity(
  companyId: string,
  entity: "Contact" | "Item" | "Sale" | "Purchase" | "ProductionOrder", // purchases: owner and admin pages only
  entityId: string,
  take = 10,
  showCosts = false // canSeeCosts(role): an item's cost (and the reason that names it) and an order's part cost are removed without it
): Promise<RecordActivity[]> {
  const client = db(companyId);
  const rows = await client.auditLog.findMany({
    where: { entity, entityId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: Math.min(Math.max(1, Math.floor(take)), 100),
    select: {
      id: true,
      userId: true,
      action: true,
      oldValue: true,
      newValue: true,
      createdAt: true,
    },
  });

  const userIds = [...new Set(rows.flatMap((r) => (r.userId ? [r.userId] : [])))];
  const users = userIds.length
    ? await client.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true },
      })
    : [];
  const names = new Map(users.map((u) => [u.id, u.name]));

  const hide = (v: unknown) => {
    const secret = entity === "Item" ? ["costPrice", "reason"] : entity === "ProductionOrder" ? ["componentCost"] : [];
    if (showCosts || !secret.length || !v || typeof v !== "object") return v;
    return Object.fromEntries(Object.entries(v).filter(([k]) => !secret.includes(k)));
  };

  return rows.map(({ userId, ...r }) => ({
    ...r,
    oldValue: hide(r.oldValue),
    newValue: hide(r.newValue),
    userName: userId ? (names.get(userId) ?? null) : null,
  }));
}
