import { Router } from 'express';
import submitController from '../controllers/submitManuscript.controller';
import multer from 'multer';
import {
  acceptFiles,
  checkTypes,
  COPYRIGHT_TYPES,
  documentsDir,
  fileStorage,
  MANUSCRIPT_TYPES,
  privateDir,
  removeUploadsIfRefused,
} from '../../utils/manuscriptFiles';
import { rateLimiter } from '../../middleware/auth.middleware';
import { z } from 'zod';
import validateRequest from '../../middleware/validateRequest';

const router = Router();

const upload = multer({
  storage: fileStorage((field) => {
    if (field === 'copyrightForm') return privateDir;
    return documentsDir;
  }),
  fileFilter: acceptFiles({
    manuscriptFile: MANUSCRIPT_TYPES,
    copyrightForm: COPYRIGHT_TYPES,
  }),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB per file
});

const submissionUpload = checkTypes(
  upload.fields([
    { name: 'manuscriptFile', maxCount: 1 },
    { name: 'copyrightForm', maxCount: 1 },
  ])
);

const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((val) => {
    if (val === '') return undefined;
    return val;
  }, schema.optional());

const orcid = z
  .string()
  .regex(/^\d{4}-\d{4}-\d{4}-\d{3}[0-9X]$/, 'Invalid ORCID format');

// Apply rate limiting to the submission endpoint
const submissionRateLimiter = rateLimiter(10, 60 * 60 * 1000); // 10 requests per hour

const submitManuscriptSchema = z.object({
  body: z
    .object({
      articleType: z.enum(
        [
          'research_article',
          'review_article',
          'short_communication',
          'case_report',
        ],
        { error: 'Choose the type of paper' }
      ),
      title: z.string().trim().min(10, 'Title must be at least 10 characters'),
      abstract: z
        .string()
        .trim()
        .min(100, 'Abstract must be at least 100 characters')
        .refine(
          (text) => text.split(/\s+/).length <= 250,
          'Abstract must be 250 words at most'
        ),
      keywords: z
        .array(z.string().trim().min(2, 'Each keyword needs 2 characters'))
        .min(3, 'Give three to six keywords')
        .max(6, 'Give three to six keywords'),
      submitter: z.object({
        name: z.string().min(1, 'Submitter name is required'),
        email: z.string().email('Invalid submitter email'),
        phoneNumber: z.string().trim().min(1, 'Telephone number is required'),
        faculty: z.string().min(1, 'Submitter department is required'),
        affiliation: z.string().min(1, 'Submitter institution is required'),
        orcid: optional(orcid),
      }),
      coAuthors: z
        .array(
          z.object({
            name: z.string().min(1, 'Co-author name is required'),
            email: z
              .string({ error: 'Co-author email is required' })
              .email('Invalid co-author email'),
            faculty: z
              .string({ error: 'Co-author department is required' })
              .trim()
              .min(1, 'Co-author department is required'),
            affiliation: z
              .string({ error: 'Co-author institution is required' })
              .trim()
              .min(1, 'Co-author institution is required'),
            orcid: optional(orcid),
          })
        )
        .optional(),
    })
    // People are told apart by email, so a shared one would merge two authors
    .superRefine((body, ctx) => {
      const taken = new Set([body.submitter.email.toLowerCase()]);
      for (const coAuthor of body.coAuthors || []) {
        const email = coAuthor.email.toLowerCase();
        if (taken.has(email)) {
          ctx.addIssue({
            code: 'custom',
            path: ['coAuthors'],
            message: `Give each author their own email. ${coAuthor.name} has one that is already used.`,
          });
        }
        taken.add(email);
      }
    }),
});

import { parseManuscriptRequest } from '../../middleware/parseManuscriptRequest';

// Route for submitting a new manuscript
router.post(
  '/manuscript',
  submissionRateLimiter,
  removeUploadsIfRefused,
  submissionUpload,
  parseManuscriptRequest,
  validateRequest(submitManuscriptSchema),
  submitController.submitManuscript
);

export default router;
