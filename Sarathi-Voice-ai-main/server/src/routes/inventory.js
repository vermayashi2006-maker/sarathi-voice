import { Router } from 'express';
import { prisma } from '../config/prisma.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, ctxOf } from '../middleware/auth.js';
import * as S from '../validators/schemas.js';
import { ok } from '../utils/http.js';
import { createProduct, moveStock, getProduct } from '../services/ops.js';
import * as P from '../services/products.js';
import { listMovements } from '../services/lists.js';
import { getSettings } from '../services/settings.js';

const r = Router();
r.use(requireAuth);

r.get('/products', validate({ query: S.product.list }), async (req, res) => ok(res, await P.listProducts(req.auth.businessId, req.valid.query)));
r.post('/products', validate({ body: S.product.create }), async (req, res) => {
  const ctx = ctxOf(req);
  const body = { ...req.valid.body };
  if (!body.lowStockThreshold) body.lowStockThreshold = (await getSettings(ctx.businessId)).lowStockDefault;
  const p = await prisma.$transaction((tx) => createProduct(tx, ctx, body));
  ok(res, P.serializeProduct(p), 201);
});
r.get('/products/:id', async (req, res) => ok(res, P.serializeProduct(await getProduct(prisma, req.auth.businessId, req.params.id, { allowArchived: true }))));
r.put('/products/:id', validate({ body: S.product.update }), async (req, res) =>
  ok(res, P.serializeProduct(await P.updateProduct(ctxOf(req), req.params.id, req.valid.body))));
r.delete('/products/:id', async (req, res) => ok(res, await P.deleteProduct(ctxOf(req), req.params.id)));
r.get('/products/:id/movements', validate({ query: S.paging }), async (req, res) => {
  await getProduct(prisma, req.auth.businessId, req.params.id, { allowArchived: true });
  ok(res, await listMovements(req.auth.businessId, req.params.id, req.valid.query));
});
r.post('/inventory/movement', validate({ body: S.product.movement }), async (req, res) => {
  const ctx = ctxOf(req);
  const out = await prisma.$transaction((tx) => moveStock(tx, ctx, req.valid.body));
  ok(res, { movement: out.movement, product: P.serializeProduct(out.product) }, 201);
});
r.get('/inventory/low-stock', async (req, res) => ok(res, await P.lowStock(req.auth.businessId)));
export default r;
