import { Router } from 'express';
import { z } from 'zod';
import contactController from './contact.controller';
import { rateLimiter } from '../middleware/auth.middleware';
import validateRequest from '../middleware/validateRequest';

const text = (max = 500) => z.string().trim().max(max).optional();

const contactSchema = z.object({
  body: z.object({
    topic: z.enum(['my_paper', 'correction', 'review', 'collaboration']),
    name: z.string().trim().min(1, 'Your name is required').max(200),
    email: z.string().trim().email('A valid email is required'),
    message: z.string().trim().min(1, 'A message is required').max(5000),
    manuscriptNumber: text(),
    paperTitle: text(),
    field: text(),
    institution: text(),
    website: text(),
  }),
});

const router = Router();

router.post(
  '/',
  rateLimiter(5, 60 * 60 * 1000),
  validateRequest(contactSchema),
  contactController.send
);

export default router;
