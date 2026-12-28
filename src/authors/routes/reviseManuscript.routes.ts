import {
  acceptFiles,
  checkTypes,
  documentsDir,
  fileStorage,
  MANUSCRIPT_TYPES,
  removeUploadsIfRefused,
} from '../../utils/manuscriptFiles';
import { Router } from 'express';
import reviseController from '../controllers/reviseManuscript.controller';
import submitRevisionController from '../controllers/submitRevision.controller';
import { authenticateAuthorToken } from '../../middleware/auth.middleware';
import multer from 'multer';
import { z } from 'zod';
import validateRequest from '../../middleware/validateRequest';

const upload = multer({
  storage: fileStorage(() => documentsDir),
  fileFilter: acceptFiles({
    manuscriptFile: MANUSCRIPT_TYPES,
    pdf: MANUSCRIPT_TYPES,
  }),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit for manuscripts
});

const router = Router();

const reviseManuscriptSchema = z.object({
  body: z.object({
    title: z.string().min(1, 'Title is required'),
    abstract: z.string().min(1, 'Abstract is required'),
    keywords: z.array(z.string()).min(1, 'Keywords are required'),
    submitter: z.object({
      name: z.string().min(1, 'Submitter name is required'),
      email: z.string().email('Invalid submitter email'),
      faculty: z.string().min(1, 'Submitter faculty is required'),
      affiliation: z.string().min(1, 'Submitter affiliation is required'),
      orcid: z.string().optional(),
    }),
    coAuthors: z
      .array(
        z.object({
          name: z.string().min(1, 'Co-author name is required'),
          email: z.string().email('Invalid co-author email'),
          faculty: z.string().min(1, 'Co-author faculty is required'),
          affiliation: z.string().min(1, 'Co-author affiliation is required'),
          orcid: z.string().optional(),
        })
      )
      .optional(),
  }),
});

import { parseManuscriptRequest } from '../../middleware/parseManuscriptRequest';

router.post(
  '/:id/revise',
  removeUploadsIfRefused,
  checkTypes(upload.single('pdf')),
  parseManuscriptRequest,
  validateRequest(reviseManuscriptSchema),
  reviseController.reviseManuscript
);

router.post(
  '/:id/submit-revision',
  authenticateAuthorToken,
  removeUploadsIfRefused,
  checkTypes(upload.single('manuscriptFile')),
  submitRevisionController.submitPostReviewRevision
);

export default router;
