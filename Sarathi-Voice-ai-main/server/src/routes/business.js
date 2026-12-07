import { Router } from 'express';
import { prisma } from '../config/prisma.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, ctxOf } from '../middleware/auth.js';
import * as S from '../validators/schemas.js';
import { ok } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { getSettings, updateSettings, settingsSchema } from '../services/settings.js';
import { loadDemoData, clearDemoData } from '../services/demo.js';
import { exportAll } from '../services/exports.js';
import { deleteAccount } from '../services/auth.js';
import { listCategories } from '../services/lists.js';
import { conflict, notFound } from '../middleware/errorHandler.js';
import { authLimiter } from '../middleware/rateLimiters.js';

const r = Router();
r.use(requireAuth);

r.get('/business', async (req, res) => ok(res, await prisma.business.findUnique({ where: { id: req.auth.businessId } })));
r.put('/business', validate({ body: S.business }), async (req, res) => {
  const ctx = ctxOf(req);
  const out = await prisma.$transaction(async (tx) => {
    const before = await tx.business.findUnique({ where: { id: ctx.businessId } });
    const after = await tx.business.update({ where: { id: ctx.businessId }, data: req.valid.body });
    await audit(tx, ctx, { entity: 'Business', entityId: ctx.businessId, action: 'UPDATE', before, after });
    return after;
  });
  ok(res, out);
});
r.post('/business/demo-data', async (req, res) => ok(res, await loadDemoData(ctxOf(req)), 201));
r.delete('/business/demo-data', async (req, res) => ok(res, await clearDemoData(ctxOf(req))));

r.get('/settings', async (req, res) => ok(res, await getSettings(req.auth.businessId)));
r.put('/settings', validate({ body: settingsSchema }), async (req, res) => ok(res, await updateSettings(req.auth.businessId, req.valid.body)));

r.get('/categories', async (req, res) => ok(res, await listCategories(req.auth.businessId)));
r.post('/categories', validate({ body: S.expense.category }), async (req, res) => {
  const name = req.valid.body.name;
  const { defaults } = await listCategories(req.auth.businessId);
  if (defaults.some((d) => d.toLowerCase() === name.toLowerCase())) throw conflict('Ye category pehle se hai.', 'DUPLICATE');
  ok(res, await prisma.category.create({ data: { businessId: req.auth.businessId, name } }), 201);
});
r.delete('/categories/:id', async (req, res) => {
  const c = await prisma.category.findFirst({ where: { id: req.params.id, businessId: req.auth.businessId } });
  if (!c) throw notFound('Category nahi mili.');
  await prisma.category.delete({ where: { id: c.id } });
  ok(res, { deleted: true });
});

r.get('/export', async (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="sarathi-backup.json"');
  ok(res, await exportAll(req.auth.businessId));
});
r.delete('/account', authLimiter, validate({ body: S.auth.deleteAccount }), async (req, res) =>
  ok(res, await deleteAccount(req.auth.userId, req.auth.businessId, req.valid.body.password)));
export default r;
