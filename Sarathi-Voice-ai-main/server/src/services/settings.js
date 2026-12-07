import { z } from 'zod';
import { prisma } from '../config/prisma.js';

export const SETTINGS_DEFAULTS = {
  confirmThreshold: 10000, // extra confirmation above this amount (Rs)
  lowStockDefault: 10,
  language: 'hinglish', // voice reply language: hi | hinglish | en
  uiLanguage: 'hinglish',
  speechRate: 1,
  spokenReplies: true,
  handsFree: false,
  voiceName: null,
  reminderTemplate: '',
};

export const settingsSchema = z
  .object({
    confirmThreshold: z.number().positive().max(10_000_000),
    lowStockDefault: z.number().min(0).max(100000),
    language: z.enum(['hi', 'hinglish', 'en']),
    uiLanguage: z.enum(['hi', 'hinglish', 'en']),
    speechRate: z.number().min(0.5).max(1.5),
    spokenReplies: z.boolean(),
    handsFree: z.boolean(),
    voiceName: z.string().max(120).nullable(),
    reminderTemplate: z.string().max(600),
  })
  .partial()
  .strict();

export async function getSettings(businessId, db = prisma) {
  const b = await db.business.findUnique({ where: { id: businessId }, select: { settings: true } });
  return { ...SETTINGS_DEFAULTS, ...(b?.settings || {}) };
}

export async function updateSettings(businessId, patch) {
  const current = await getSettings(businessId);
  const next = { ...current, ...patch };
  await prisma.business.update({ where: { id: businessId }, data: { settings: next, language: next.language } });
  return next;
}
