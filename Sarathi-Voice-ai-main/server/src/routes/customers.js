import { Router } from 'express';
import { prisma } from '../config/prisma.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, ctxOf } from '../middleware/auth.js';
import * as S from '../validators/schemas.js';
import { ok } from '../utils/http.js';
import { createCustomer } from '../services/ops.js';
import * as C from '../services/customers.js';
import { ledgerCsv, ledgerPdf } from '../services/exports.js';

const r = Router();
r.use(requireAuth);

r.get('/', validate({ query: S.customer.list }), async (req, res) => ok(res, await C.listCustomers(req.auth.businessId, req.valid.query)));
r.post('/', validate({ body: S.customer.create }), async (req, res) => {
  const ctx = ctxOf(req);
  const c = await prisma.$transaction((tx) => createCustomer(tx, ctx, req.valid.body));
  ok(res, await C.getCustomerDetail(ctx.businessId, c.id), 201);
});
r.get('/:id', async (req, res) => ok(res, await C.getCustomerDetail(req.auth.businessId, req.params.id)));
r.put('/:id', validate({ body: S.customer.update }), async (req, res) => {
  await C.updateCustomer(ctxOf(req), req.params.id, req.valid.body);
  ok(res, await C.getCustomerDetail(req.auth.businessId, req.params.id));
});
r.delete('/:id', async (req, res) => ok(res, await C.deleteCustomer(ctxOf(req), req.params.id)));

r.get('/:id/ledger', validate({ query: S.customer.ledger }), async (req, res) => {
  const ledger = await C.getLedger(req.auth.businessId, req.params.id);
  const { format } = req.valid.query;
  if (format === 'json') return ok(res, ledger);
  const shop = (await prisma.business.findUnique({ where: { id: req.auth.businessId } })).name;
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="khata-${ledger.customer.name.replace(/[^a-z0-9]/gi, '_')}.csv"`);
    return res.send(ledgerCsv(ledger));
  }
  if (format === 'pdf') return ledgerPdf(res, ledger, shop);
  return ok(res, { text: C.ledgerText(ledger, shop) });
});
r.get('/:id/reminder', validate({ query: S.customer.reminder }), async (req, res) =>
  ok(res, await C.buildReminder(req.auth.businessId, req.params.id, req.valid.query.lang)));
export default r;
