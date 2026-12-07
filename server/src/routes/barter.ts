import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../services/auth.js';
import { assertPlayerAllowedForMarket } from '../services/qqWhitelist.js';
import { barterMutationResult, closeBarterOrder, createBarterOrder, fillBarterOrder, listBarterOrders, listBarterTrades, listOwnBarterOrders, parseBarterCreation, startBarterExpiryScheduler } from '../services/barterExchange.js';

const paging = z.object({ cursor: z.string().regex(/^\d{1,16}$/).optional(), limit: z.coerce.number().int().min(1).max(50).default(24) });
const flag = z.enum(['true', 'false']).transform(value => value === 'true');
const publicQuery = paging.extend({ canFulfill: flag.default('true'), offersMastery: flag.default('true'), rarity: z.enum(['mythic', 'exotic', 'arcane']).optional(), targetFishId: z.string().min(1).max(64).optional(), onlyMyTargets: flag.optional() });
const ownQuery = paging.extend({ status: z.enum(['active', 'filled', 'cancelled', 'expired', 'closed']).default('active') });
const pairSchema = z.object({ requestFishId: z.string().min(1).max(64), offerFishId: z.string().min(1).max(64) }).strict();
function id(request: FastifyRequest) { return z.string().uuid().parse((request.params as { offerId: string }).offerId); }
function key(request: FastifyRequest) { return request.headers['idempotency-key'] === undefined ? undefined : z.string().trim().min(1).max(128).parse(request.headers['idempotency-key']); }

export async function registerBarterRoutes(app: FastifyInstance, playerPublic: (playerId: string) => Promise<unknown>) {
  app.get('/api/barter/orders', async (request, reply) => {
    const player = await requireAuth(request, reply);
    const query = publicQuery.parse(request.query);
    return listBarterOrders(player.id, { ...query, canFulfill: query.onlyMyTargets ?? query.canFulfill });
  });
  app.post('/api/barter/orders', async (request, reply) => {
    const player = await requireAuth(request, reply);
    await assertPlayerAllowedForMarket(player.id);
    const outcome = await createBarterOrder(player.id, parseBarterCreation(request.body), key(request));
    return { ...await barterMutationResult(outcome, player.id), player: await playerPublic(player.id) };
  });
  for (const path of ['/api/barter/orders/:offerId/fill', '/api/barter/orders/:offerId/accept']) {
    app.post(path, async (request, reply) => {
      const player = await requireAuth(request, reply);
      await assertPlayerAllowedForMarket(player.id);
      const pair = request.body === undefined ? undefined : pairSchema.parse(request.body);
      const outcome = await fillBarterOrder(player.id, id(request), pair, key(request));
      return { ...await barterMutationResult(outcome, player.id), player: await playerPublic(player.id) };
    });
  }
  const cancel = async (request: FastifyRequest, reply: any) => {
    const player = await requireAuth(request, reply);
    const outcome = await closeBarterOrder(player.id, id(request), false, key(request));
    return { ...await barterMutationResult(outcome, player.id), player: await playerPublic(player.id) };
  };
  app.delete('/api/barter/orders/:offerId', cancel);
  app.post('/api/barter/orders/:offerId/cancel', cancel);
  app.get('/api/barter/me/orders', async (request, reply) => {
    const player = await requireAuth(request, reply);
    return listOwnBarterOrders(player.id, ownQuery.parse(request.query));
  });
  app.get('/api/barter/me/trades', async (request, reply) => {
    const player = await requireAuth(request, reply);
    return listBarterTrades(player.id, paging.parse(request.query));
  });
  if (process.env.NODE_ENV !== 'test') {
    const stop = startBarterExpiryScheduler();
    app.addHook('onClose', async () => stop());
  }
}
