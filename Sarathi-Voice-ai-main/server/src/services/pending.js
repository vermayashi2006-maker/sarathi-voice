// Pending actions: nothing the voice assistant understands is saved until a PendingAction is confirmed.
import crypto from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { D, inr, fmtQty } from '../utils/money.js';
import { AppError, conflict, notFound, badRequest } from '../middleware/errorHandler.js';
import { normalizeText } from '../ai/normalizer.js';
import { logger } from '../utils/logger.js';
import {
  addCredit, addExpense, addRepayment, createCustomer, createProduct, createSale, moveStock, undoTransaction,
  checkAmount, checkQty, requireExtraConfirm, getCustomer, getProduct,
} from './ops.js';
import { getSettings } from './settings.js';
import { msg } from './messages.js';

export const PENDING_TTL_MS = 2 * 60 * 1000;
const DUP_WINDOW_MS = 60 * 1000;
const WRITE_WITH_AMOUNT = ['ADD_SALE', 'ADD_EXPENSE', 'ADD_CREDIT', 'RECORD_REPAYMENT'];

export const titleCase = (s) => String(s).trim().replace(/\S+/g, (w) => (/^[a-z]/i.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w));

export const signatureOf = (p) =>
  [p.intent, p.customerId || p.customerName || '', p.productId || p.productName || '', p.amount ?? '', p.quantity ?? '', p.category || '', p.undo?.id || ''].join('|');

export function describe(lang, p) {
  const amt = p.amount != null ? inr(p.amount) : '';
  const qty = p.quantity != null ? `${fmtQty(p.quantity)}${p.unit ? ` ${p.unit}` : ''}` : '';
  switch (p.intent) {
    case 'ADD_CREDIT': return msg(lang, p.createCustomer ? 'q_credit_new' : 'q_credit', { name: p.customerName, amt });
    case 'RECORD_REPAYMENT': return msg(lang, 'q_repay', { name: p.customerName, amt });
    case 'ADD_SALE': return msg(lang, 'q_sale', { amt, prod: p.productName });
    case 'ADD_EXPENSE': return msg(lang, 'q_expense', { amt, cat: p.category || 'Other' });
    case 'ADD_STOCK': return msg(lang, p.createProduct ? 'q_stock_in_new' : 'q_stock_in', { prod: p.productName, qty });
    case 'REMOVE_STOCK': return msg(lang, 'q_stock_out', { prod: p.productName, qty });
    case 'UPDATE_STOCK': return msg(lang, 'q_stock_set', { prod: p.productName, qty });
    case 'UNDO': return msg(lang, 'q_undo', { what: p.undo?.what });
    default: return '';
  }
}

export const pendingView = (p) => ({
  id: p.id, type: p.type, status: p.status, summary: p.summary, payload: p.payload, expiresAt: p.expiresAt,
  requiresExtraConfirm: p.requiresExtraConfirm, duplicateWarning: p.duplicateWarning, executedAt: p.executedAt,
  result: p.result, failureReason: p.failureReason, createdAt: p.createdAt,
});

export async function expireStale(businessId) {
  await prisma.pendingAction.updateMany({ where: { businessId, status: 'PENDING', expiresAt: { lt: new Date() } }, data: { status: 'EXPIRED' } });
}

export const getActivePending = (businessId, sessionId) =>
  prisma.pendingAction.findFirst({ where: { businessId, sessionId, status: 'PENDING', expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });

async function isDuplicate(businessId, sig) {
  const recent = await prisma.pendingAction.findMany({ where: { businessId, status: 'EXECUTED', executedAt: { gt: new Date(Date.now() - DUP_WINDOW_MS) } }, select: { payload: true } });
  return recent.some((r) => r.payload?.signature === sig);
}

export async function createPending(ctx, { sessionId, interactionId, payload, lang, idempotencyKey }) {
  const key = idempotencyKey || crypto.randomUUID();
  const existing = await prisma.pendingAction.findUnique({ where: { businessId_idempotencyKey: { businessId: ctx.businessId, idempotencyKey: key } } });
  if (existing) return existing; // retried request: never create a second action
  const settings = await getSettings(ctx.businessId);
  const full = { ...payload, lang };
  full.signature = signatureOf(full);
  // only one live pending action per session: a new command supersedes the old one
  if (sessionId) {
    await prisma.pendingAction.updateMany({ where: { businessId: ctx.businessId, sessionId, status: 'PENDING' }, data: { status: 'CANCELLED' } });
  }
  return prisma.pendingAction.create({
    data: {
      businessId: ctx.businessId, userId: ctx.userId, sessionId: sessionId || null, interactionId: interactionId || null,
      type: full.intent, payload: full, summary: describe(lang, full), status: 'PENDING',
      expiresAt: new Date(Date.now() + PENDING_TTL_MS), idempotencyKey: key,
      requiresExtraConfirm: WRITE_WITH_AMOUNT.includes(full.intent) && D(full.amount ?? 0).gt(D(settings.confirmThreshold)),
      duplicateWarning: await isDuplicate(ctx.businessId, full.signature),
    },
  });
}

async function runPayload(tx, ctx, p) {
  switch (p.intent) {
    case 'ADD_SALE': {
      const r = await createSale(tx, ctx, { amount: p.amount, productId: p.productId, productName: p.productName, quantity: p.quantity, unit: p.unit, paymentMode: p.paymentMode, customerId: p.customerId, note: p.description, date: p.date });
      return { entity: 'Sale', id: r.sale.id, warnings: r.warnings };
    }
    case 'ADD_EXPENSE': {
      const r = await addExpense(tx, ctx, { amount: p.amount, category: p.category, description: p.description, date: p.date });
      return { entity: 'Expense', id: r.expense.id };
    }
    case 'ADD_CREDIT': {
      const customerId = p.createCustomer ? (await createCustomer(tx, ctx, { name: p.customerName })).id : p.customerId;
      const r = await addCredit(tx, ctx, { customerId, amount: p.amount, note: p.description, date: p.date });
      return { entity: 'CreditTransaction', id: r.credit.id, outstanding: r.outstanding.toString(), warnings: r.warnings };
    }
    case 'RECORD_REPAYMENT': {
      const r = await addRepayment(tx, ctx, { customerId: p.customerId, amount: p.amount, note: p.description, date: p.date });
      return { entity: 'CreditTransaction', id: r.credit.id, outstanding: r.outstanding.toString() };
    }
    case 'ADD_STOCK':
    case 'REMOVE_STOCK':
    case 'UPDATE_STOCK': {
      let productId = p.productId;
      if (p.createProduct) productId = (await createProduct(tx, ctx, { name: p.productName, unit: p.unit || 'piece', quantity: 0 })).id;
      const type = p.intent === 'ADD_STOCK' ? 'IN' : p.intent === 'REMOVE_STOCK' ? 'OUT' : 'ADJUST';
      const r = await moveStock(tx, ctx, {
        productId, type, quantity: p.quantity, newQuantity: p.quantity, date: p.date,
        reason: p.intent === 'ADD_STOCK' ? 'purchase' : p.intent === 'REMOVE_STOCK' ? (p.description === 'damage' ? 'damage' : 'sale') : 'correction',
      });
      return { entity: 'StockMovement', id: r.movement.id, stockAfter: r.after.toString(), unit: r.product.unit };
    }
    case 'UNDO': {
      const r = await undoTransaction(tx, ctx, p.undo.kind, p.undo.id);
      return { entity: 'Undo', id: r.reversalId };
    }
    default: throw badRequest('Ye action execute nahi ho sakta.', 'UNSUPPORTED_ACTION');
  }
}

export function doneMessage(lang, p, result) {
  const amt = p.amount != null ? inr(p.amount) : '';
  switch (p.intent) {
    case 'ADD_CREDIT': return msg(lang, 'done_credit', { name: p.customerName, amt });
    case 'RECORD_REPAYMENT': return msg(lang, 'done_repay', { name: p.customerName, amt, left: inr(result.outstanding) });
    case 'ADD_SALE': return msg(lang, 'done_sale', { amt });
    case 'ADD_EXPENSE': return msg(lang, 'done_expense', { amt });
    case 'ADD_STOCK': case 'REMOVE_STOCK': case 'UPDATE_STOCK':
      return msg(lang, 'done_stock', { prod: p.productName, qty: `${fmtQty(result.stockAfter)} ${result.unit || ''}`.trim() });
    case 'UNDO': return msg(lang, 'done_undo');
    default: return 'Ho gaya.';
  }
}

// Executes exactly once. Safe against double taps / retries / races (atomic PENDING -> CONFIRMED claim).
export async function executePending(ctx, id, { confirmAmount, acknowledgeDuplicate = false } = {}) {
  const p = await prisma.pendingAction.findFirst({ where: { id, businessId: ctx.businessId } });
  if (!p) throw notFound('Pending action nahi mila.', 'PENDING_NOT_FOUND');
  const lang = p.payload.lang || 'hinglish';
  if (p.status === 'EXECUTED' || p.status === 'CONFIRMED') throw conflict(msg(lang, 'already_done'), 'ALREADY_EXECUTED');
  if (p.status === 'CANCELLED') throw conflict('Ye action cancel ho chuka hai.', 'ACTION_CANCELLED');
  if (p.status === 'FAILED') throw conflict(`Ye action fail ho chuka hai: ${p.failureReason || ''}`, 'ACTION_FAILED');
  if (p.status === 'EXPIRED' || p.expiresAt < new Date()) {
    await prisma.pendingAction.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
    throw new AppError(410, 'ACTION_EXPIRED', msg(lang, 'expired'));
  }

  if (p.requiresExtraConfirm) {
    // the second confirmation may be typed digits or a spoken amount ("das hazaar")
    const typed = confirmAmount !== undefined && confirmAmount !== null ? String(confirmAmount) : '';
    const parsed = /^\s*[\d.,]+\s*$/.test(typed) ? typed.replaceAll(',', '') : normalizeText(typed).numberValues[0];
    const settings = await getSettings(ctx.businessId);
    requireExtraConfirm(settings, p.payload.amount, parsed);
  }
  if (p.duplicateWarning && !acknowledgeDuplicate) {
    throw conflict(msg(lang, 'dup_warn'), 'DUPLICATE_WARNING', { acknowledgeRequired: true });
  }

  const vctx = { businessId: ctx.businessId, userId: ctx.userId, source: 'VOICE' };
  try {
    const result = await prisma.$transaction(async (tx) => {
      const claim = await tx.pendingAction.updateMany({ where: { id, businessId: ctx.businessId, status: 'PENDING', expiresAt: { gt: new Date() } }, data: { status: 'CONFIRMED' } });
      if (claim.count !== 1) throw conflict(msg(lang, 'already_done'), 'ALREADY_EXECUTED');
      const res = await runPayload(tx, vctx, p.payload);
      await tx.pendingAction.update({ where: { id }, data: { status: 'EXECUTED', executedAt: new Date(), result: res } });
      return res;
    }, { timeout: 15_000 });
    return { pending: pendingView(await prisma.pendingAction.findUnique({ where: { id } })), result, message: doneMessage(lang, p.payload, result) };
  } catch (e) {
    if (!(e instanceof AppError && e.code === 'ALREADY_EXECUTED')) {
      // the transaction rolled back, so the row is PENDING again; record why it failed
      await prisma.pendingAction.updateMany({ where: { id, businessId: ctx.businessId, status: 'PENDING' }, data: { status: 'FAILED', failureReason: String(e.message).slice(0, 300) } });
      logger.warn({ code: e.code, pendingId: id }, 'pending action failed');
    }
    throw e;
  }
}

export async function cancelPending(ctx, id) {
  const p = await prisma.pendingAction.findFirst({ where: { id, businessId: ctx.businessId } });
  if (!p) throw notFound('Pending action nahi mila.', 'PENDING_NOT_FOUND');
  const claim = await prisma.pendingAction.updateMany({ where: { id, businessId: ctx.businessId, status: 'PENDING' }, data: { status: 'CANCELLED' } });
  if (claim.count !== 1) {
    throw conflict(p.status === 'EXECUTED' ? 'Ye action pehle hi ho chuka hai, cancel nahi ho sakta.' : `Ye action ${p.status} hai.`, 'CANNOT_CANCEL');
  }
  return pendingView(await prisma.pendingAction.findUnique({ where: { id } }));
}

// Edit before confirming (from the confirmation card, or by voice "nahi 600").
export async function editPending(ctx, id, patch) {
  const p = await prisma.pendingAction.findFirst({ where: { id, businessId: ctx.businessId } });
  if (!p) throw notFound('Pending action nahi mila.', 'PENDING_NOT_FOUND');
  if (p.status !== 'PENDING' || p.expiresAt < new Date()) throw conflict('Ye action ab edit nahi ho sakta (expire / complete).', 'NOT_EDITABLE');
  const payload = { ...p.payload };
  if (patch.amount !== undefined) payload.amount = checkAmount(patch.amount).toString();
  if (patch.quantity !== undefined) payload.quantity = checkQty(patch.quantity).toString();
  if (patch.customerId) {
    const c = await getCustomer(prisma, ctx.businessId, patch.customerId);
    payload.customerId = c.id; payload.customerName = c.name; payload.createCustomer = false;
  }
  if (patch.productId) {
    const pr = await getProduct(prisma, ctx.businessId, patch.productId);
    payload.productId = pr.id; payload.productName = pr.name; payload.createProduct = false; payload.unit = payload.unit || pr.unit;
  }
  for (const k of ['date', 'category', 'description', 'paymentMode']) if (patch[k] !== undefined) payload[k] = patch[k];
  payload.signature = signatureOf(payload);
  const settings = await getSettings(ctx.businessId);
  const lang = payload.lang || 'hinglish';
  const updated = await prisma.pendingAction.update({
    where: { id },
    data: {
      payload, summary: describe(lang, payload), expiresAt: new Date(Date.now() + PENDING_TTL_MS),
      requiresExtraConfirm: WRITE_WITH_AMOUNT.includes(payload.intent) && D(payload.amount ?? 0).gt(D(settings.confirmThreshold)),
      duplicateWarning: await isDuplicate(ctx.businessId, payload.signature),
    },
  });
  return updated;
}
