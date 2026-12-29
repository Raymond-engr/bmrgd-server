import manuscriptFilesController from '../controllers/admin/manuscriptFiles.controller';
import {
  acceptFiles,
  checkTypes,
  documentsDir,
  fileStorage,
  removeUploadsIfRefused,
} from '../utils/manuscriptFiles';
import express, { Request } from 'express';
import { z } from 'zod';
import validateRequest from '../middleware/validateRequest';
import paymentController from '../controllers/admin/payment.controller';
import { PaymentStatus } from '../Manuscript_Submission/models/manuscript.model';
import adminController from '../controllers/admin.controller';
import { parseManuscriptRequest } from '../middleware/parseManuscriptRequest';
import {
  authenticateAdminToken,
  rateLimiter,
} from '../middleware/auth.middleware';
import authorManagementRoutes from '../authors/routes/author-management.routes';
import assignReviewRoutes from '../Review_System/routes/assignReview.routes';
import reassignReviewRoutes from '../Review_System/routes/reAssignReviewers.routes';
import manuscriptReviewsRoutes from '../Review_System/routes/manuscriptReviews.routes';
import finalDecisionsRoutes from '../Review_System/routes/finalDecisions.routes';
import adminReviewRoutes from '../Review_System/routes/adminReview.routes';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import dynamicEmailController from '../controllers/admin/dynamicEmail.controller';

const router = express.Router();

const paymentSchema = z.object({
  params: z.object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid manuscript ID format'),
  }),
  body: z.object({
    status: z.nativeEnum(PaymentStatus),
    note: z.string().max(1000).optional(),
  }),
});

// The copy without names must be .docx: an old .doc cannot be cleaned
const upload = multer({
  storage: fileStorage(() => documentsDir),
  fileFilter: acceptFiles({
    file: ['.docx'],
  }),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit for manuscripts
});

// Middleware for handling the single manuscript file upload
const manuscriptUpload = checkTypes(upload.single('file'));

const getEmailAttachmentsPath = (): string => {
  if (process.env.NODE_ENV === 'production') {
    // Relative to dist/routes/
    return path.join(__dirname, '..', 'uploads', 'email-attachments');
  } else {
    // Relative to project root
    return path.join(process.cwd(), 'src', 'uploads', 'email-attachments');
  }
};

// Add multer configuration for email attachments
const emailAttachmentStorage = multer.diskStorage({
  destination: function (_req, _file, cb) {
    const uploadPath = getEmailAttachmentsPath();
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: function (_req, file, cb) {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const extension = path.extname(file.originalname);
    cb(null, `attachment-${uniqueSuffix}${extension}`);
  },
});

const emailAttachmentFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback
) => {
  // Allow images, PDFs, and DOCX
  const allowedMimes = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif',
    'image/webp',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ];

  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(
      new Error(
        'Invalid file type. Only images, PDFs, and DOCX files are allowed.'
      )
    );
  }
};

const emailAttachmentUpload = multer({
  storage: emailAttachmentStorage,
  fileFilter: emailAttachmentFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit per file
    files: 5, // Maximum 5 files
  },
});

const adminRateLimiter = rateLimiter(5000, 60 * 60 * 1000);

router.get(
  '/manuscripts',
  authenticateAdminToken,
  adminRateLimiter,
  adminController.getAllManuscripts
);

router.get(
  '/manuscripts/search',
  authenticateAdminToken,
  adminRateLimiter,
  adminController.searchManuscripts
);

router.get(
  '/manuscripts/:id',
  authenticateAdminToken,
  adminRateLimiter,
  adminController.getManuscriptById
);

router.get(
  '/manuscripts/:id/copyright-form',
  authenticateAdminToken,
  adminRateLimiter,
  manuscriptFilesController.copyrightForm
);

router.get(
  '/manuscripts/:id/original',
  authenticateAdminToken,
  adminRateLimiter,
  manuscriptFilesController.original
);

router.get(
  '/statistics',
  authenticateAdminToken,
  adminRateLimiter,
  adminController.getManuscriptStatistics
);

router.get(
  '/faculties-with-manuscripts',
  authenticateAdminToken,
  adminRateLimiter,
  adminController.getFacultiesWithManuscripts
);

router.get(
  '/faculties/data',
  authenticateAdminToken,
  adminRateLimiter,
  adminController.getFacultyData
);

router.post(
  '/faculties/assign',
  authenticateAdminToken,
  adminRateLimiter,
  adminController.assignFaculty
);

router.patch(
  '/manuscripts/:id/payment',
  authenticateAdminToken,
  adminRateLimiter,
  validateRequest(paymentSchema),
  paymentController.update
);

router.put(
  '/manuscripts/:id/edit',
  authenticateAdminToken,
  adminRateLimiter,
  removeUploadsIfRefused,
  manuscriptUpload,
  adminController.editManuscript
);

router.put(
  '/manuscripts/:id/edit-revised',
  authenticateAdminToken,
  adminRateLimiter,
  removeUploadsIfRefused,
  manuscriptUpload,
  adminController.editRevisedManuscript
);

router.patch(
  '/manuscripts/:id/archive',
  authenticateAdminToken,
  adminRateLimiter,
  adminController.toggleManuscriptArchiveStatus
);

router.use('/author-management', authorManagementRoutes);
router.use('/assign-review', assignReviewRoutes);
router.use('/reassign-review', reassignReviewRoutes);
router.use('/manuscript-reviews', manuscriptReviewsRoutes);
router.use('/decisions', finalDecisionsRoutes);
router.use('/', adminReviewRoutes);

router.get(
  '/campaign/recipients',
  authenticateAdminToken,
  adminRateLimiter,
  dynamicEmailController.getRecipients
);

router.post(
  '/campaign/preview',
  authenticateAdminToken,
  adminRateLimiter,
  emailAttachmentUpload.array('attachments', 5),
  dynamicEmailController.previewEmail
);

router.post(
  '/campaign/send',
  authenticateAdminToken,
  adminRateLimiter,
  emailAttachmentUpload.array('attachments', 5),
  dynamicEmailController.sendCampaign
);

export default router;
