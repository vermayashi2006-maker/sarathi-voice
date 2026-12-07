import { prisma } from '../config/prisma.js';

const plain = (v) => (v === undefined || v === null ? undefined : JSON.parse(JSON.stringify(v)));

// Every create / update / delete / undo goes through here (inside the same DB transaction).
export async function audit(tx, ctx, { entity, entityId, action, before, after }) {
  await tx.auditLog.create({
    data: {
      businessId: ctx.businessId,
      userId: ctx.userId ?? null,
      entity,
      entityId,
      action,
      before: plain(before),
      after: plain(after),
      source: ctx.source || 'MANUAL',
    },
  });
}

export async function listAudit(businessId, { page = 1, pageSize = 50, entity }) {
  const where = { businessId, ...(entity ? { entity } : {}) };
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.auditLog.count({ where }),
  ]);
  return { items, total, page, pageSize };
}
