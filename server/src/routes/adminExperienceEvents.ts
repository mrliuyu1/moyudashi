import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createExperienceEvent, listExperienceEvents, revokeExperienceEvent } from '../services/experienceEvents.js';

export async function registerAdminExperienceEventRoutes(app: FastifyInstance, authorize: (req: any, reply: any) => Promise<unknown>, actor: string) {
  app.get('/api/admin/experience-events', async (req, reply) => {
    await authorize(req, reply);
    return listExperienceEvents();
  });
  app.post('/api/admin/experience-events', async (req, reply) => {
    await authorize(req, reply);
    const body = z.object({
      name: z.string().trim().min(1).max(60),
      bonusPercent: z.number().min(0.01).max(10000).multipleOf(0.01),
      durationHours: z.number().min(1 / 60).max(720),
    }).parse(req.body);
    return createExperienceEvent(body, actor);
  });
  app.delete('/api/admin/experience-events/:id', async (req, reply) => {
    await authorize(req, reply);
    const id = z.string().uuid().parse((req.params as { id: string }).id);
    return revokeExperienceEvent(id, actor);
  });
}
