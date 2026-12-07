import { Router } from 'express';
import { prisma } from '../config/prisma.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, ctxOf } from '../middleware/auth.js';
import * as S from '../validators/schemas.js';
import { ok } from '../utils/http.js';
import { createSale, addExpense, addCredit, addRepayment, undoTransaction, requireExtraConfirm } from '../services/ops.js';
import { getSettings } from '../services/settings.js';
import { listSales, listExpenses, listCredits } from '../services/lists.js';
import { listAudit } from '../services/audit.js';
import { getCustomerDetail } from '../services/customers.js';
import { notFound } from '../middleware/errorHandler.js';

const r = Router();
r.use(requireAuth);

// Manual forms use the same operations as confirmed voice actions. Above the configurable threshold the
// client must also send confirmAmount (the amount typed again) - same rule as voice.
const guard = async (req, amount) => requireExtraConfirm(await getSettings(req.auth.businessId), amount, req.valid.body.confirmAmount);

r.get('/sales', validate({ query: S.sale.list }), async (req, res) => ok(res, await listSales(req.auth.businessId, req.valid.query)));
r.get('/sales/:id', async (req, res) => {
  const s = await prisma.sale.findFirst({ where: { id: req.params.id, businessId: req.auth.businessId }, include: { customer: { select: { name: true } }, product: { select: { name: true, unit: true } } } });
  if (!s) throw notFound('Sale nahi mili.');
  ok(res, s);
});
r.post('/sales', validate({ body: S.sale.create }), async (req, res) => {
  await guard(req, req.valid.body.amount);
  const ctx = ctxOf(req);
  const { confirmAmount, ...d } = req.valid.body;
  ok(res, await prisma.$transaction((tx) => createSale(tx, ctx, d)), 201);
});

r.get('/expenses', validate({ query: S.expense.list }), async (req, res) => ok(res, await listExpenses(req.auth.businessId, req.valid.query)));
r.post('/expenses', validate({ body: S.expense.create }), async (req, res) => {
  await guard(req, req.valid.body.amount);
  const ctx = ctxOf(req);
  const { confirmAmount, ...d } = req.valid.body;
  ok(res, await prisma.$transaction((tx) => addExpense(tx, ctx, d)), 201);
});

r.get('/credits', validate({ query: S.credit.list }), async (req, res) => ok(res, await listCredits(req.auth.businessId, req.valid.query)));
r.post('/credits', validate({ body: S.credit.create }), async (req, res) => {
  await guard(req, req.valid.body.amount);
  const ctx = ctxOf(req);
  const { confirmAmount, ...d } = req.valid.body;
  const out = await prisma.$transaction((tx) => addCredit(tx, ctx, d));
  ok(res, { ...out, outstanding: out.outstanding.toString(), customer: await getCustomerDetail(ctx.businessId, d.customerId) }, 201);
});
r.post('/credits/repayment', validate({ body: S.credit.create }), async (req, res) => {
  await guard(req, req.valid.body.amount);
  const ctx = ctxOf(req);
  const { confirmAmount, ...d } = req.valid.body;
  const out = await prisma.$transaction((tx) => addRepayment(tx, ctx, d));
  ok(res, { ...out, outstanding: out.outstanding.toString(), customer: await getCustomerDetail(ctx.businessId, d.customerId) }, 201);
});

// Undo creates a compensating (reversal) entry; the original stays visible in history.
r.post('/transactions/:id/undo', validate({ body: S.undo }), async (req, res) => {
  const ctx = ctxOf(req);
  ok(res, await prisma.$transaction((tx) => undoTransaction(tx, ctx, req.valid.body.kind, req.params.id)));
});
r.get('/audit', validate({ query: S.audit }), async (req, res) => ok(res, await listAudit(req.auth.businessId, req.valid.query)));
export default r;
