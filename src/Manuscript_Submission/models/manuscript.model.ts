import mongoose, { Document, Schema, Types } from 'mongoose';
import { ArticleType } from '../../Articles/model/article.model';

// Manuscript status through the workflow
export enum ManuscriptStatus {
  SUBMITTED = 'submitted',
  UNDER_REVIEW = 'under_review',
  IN_RECONCILIATION = 'in_reconciliation',
  REVIEW_COMMUNICATED = 'review_communicated',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  MINOR_REVISION = 'minor_revision',
  MAJOR_REVISION = 'major_revision',
  REVISED = 'revised',
  SUPERSEDED = 'superseded',
}

// Review decision types
export enum ReviewDecision {
  PUBLISHABLE = 'publishable',
  NOT_PUBLISHABLE = 'not_publishable',
  PUBLISHABLE_WITH_MINOR_REVISION = 'publishable_with_minor_revision',
  PUBLISHABLE_WITH_MAJOR_REVISION = 'publishable_with_major_revision',
}

// The publication fee, due once a paper is accepted
export const PaymentStatus = {
  NOT_DUE: 'not_due',
  DUE: 'due',
  PAID: 'paid',
  WAIVED: 'waived',
} as const;

export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export interface IPaymentChange {
  status: PaymentStatus;
  note?: string;
  updatedBy?: Types.ObjectId;
  updatedAt?: Date;
}

// Manuscript interface extending Mongoose Document
export interface IManuscript extends Document {
  // Basic Metadata
  title: string;
  assignedReviewerCount?: number;
  abstract: string;
  keywords: string[];

  // File Information
  pdfFile: string; // URL path to PDF
  originalFilename: string;
  fileSize: number; // In bytes
  fileType: string; // MIME type
  revisedPdfFile?: string; // URL path to revised PDF, if applicable
  originPdfFile?: string;
  originRevisedPdfFile?: string;

  // Authorship
  articleType?: ArticleType;
  manuscriptNumber?: string;
  copyrightForm?: string; // Admin download URL
  copyrightFormName?: string; // File name in the private folder
  originPdfName?: string;
  originRevisedPdfName?: string;
  submitter: Types.ObjectId; // Reference to User (primary author)
  coAuthors: Types.ObjectId[]; // Co-authors who are also users or will be users as they'll be created as users upon submission
  incompleteCoAuthors: Types.ObjectId[]; // Co-authors with incomplete information
  /** Each author as typed for this paper: the submitter, then the co-authors. */
  authorsAsEntered?: {
    user: Types.ObjectId;
    name: string;
    faculty: string;
    affiliation: string;
  }[];

  // Workflow Status
  status: ManuscriptStatus;
  revisionType?: 'minor' | 'major';
  originalReviewer?: Types.ObjectId; // Reviewer who recommended major revision

  // Revision Tracking
  revisedFrom?: Types.ObjectId;
  revisionAllowed?: boolean;
  reviewersForRevision?: Types.ObjectId[];
  supersededBy?: Types.ObjectId;

  isArchived?: boolean; // New field for archiving
  archiveReason?: string; // New field for archiving/unarchiving comments
  unarchiveReason?: string;

  // Review Results (populated after review completion)
  reviewDecision?: ReviewDecision;
  reviewComments?: {
    commentsForAuthor?: string;
    confidentialCommentsToEditor?: string;
  };
  reviewedAt?: Date;

  payment?: IPaymentChange & { history?: IPaymentChange[] };

  // Audit Trail for Admin Overrides
  overrideHistory?: Array<{
    adminId: Types.ObjectId;
    fromStatus: string;
    toStatus: string;
    reason: string;
    timestamp: Date;
    silentUpdate: boolean;
  }>;

  // Timestamps
  createdAt: Date;
  updatedAt: Date;
}

// Manuscript Schema Definition
const ManuscriptSchema: Schema<IManuscript> = new Schema(
  {
    // Basic Metadata
    title: {
      type: String,
      required: [true, 'Manuscript title is required'],
      trim: true,
      minlength: [10, 'Title must be at least 10 characters'],
      maxlength: [500, 'Title cannot exceed 500 characters'],
    },
    abstract: {
      type: String,
      required: [true, 'Abstract is required'],
      trim: true,
      minlength: [100, 'Abstract must be at least 100 characters'],
      maxlength: [5000, 'Abstract cannot exceed 5000 characters'],
    },
    keywords: [
      {
        type: String,
        trim: true,
        minlength: [2, 'Keyword must be at least 2 characters'],
        maxlength: [150, 'Keyword cannot exceed 150 characters'],
      },
    ],

    // File Information
    pdfFile: {
      type: String,
      required: [true, 'PDF file is required'],
    },
    originalFilename: {
      type: String,
      required: true,
    },
    fileSize: {
      type: Number,
      required: true,
    },
    fileType: {
      type: String,
      required: true,
      default: 'application/pdf',
    },
    revisedPdfFile: {
      type: String, // Only present if this is a revised submission
    },
    originPdfFile: {
      type: String,
    },
    originRevisedPdfFile: {
      type: String,
    },

    articleType: {
      type: String,
      enum: Object.values(ArticleType),
    },

    manuscriptNumber: {
      type: String,
      unique: true,
      sparse: true,
    },
    copyrightForm: String,
    copyrightFormName: { type: String, select: false },
    originPdfName: { type: String, select: false },
    originRevisedPdfName: { type: String, select: false },

    // Authorship
    submitter: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Submitter is required'],
    },
    coAuthors: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    authorsAsEntered: [
      {
        _id: false,
        user: { type: Schema.Types.ObjectId, ref: 'User' },
        name: String,
        faculty: String,
        affiliation: String,
      },
    ],
    incompleteCoAuthors: [
      {
        type: Schema.Types.ObjectId,
        ref: 'IncompleteCoAuthor',
      },
    ],

    // Workflow Status
    status: {
      type: String,
      enum: Object.values(ManuscriptStatus),
      default: ManuscriptStatus.SUBMITTED,
    },

    revisionType: {
      type: String,
      enum: ['minor', 'major'],
      // Only set when status is minor_revision or major_revision
    },

    // Add field to track original reviewer for major revisions
    originalReviewer: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      // Set when assigning major revision decision
    },

    // Revision Tracking
    revisedFrom: {
      type: Schema.Types.ObjectId,
      ref: 'Manuscript',
    },

    revisionAllowed: {
      type: Boolean,
      default: false,
    },
    reviewersForRevision: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    supersededBy: {
      type: Schema.Types.ObjectId,
      ref: 'Manuscript',
    },

    // Archives management
    isArchived: {
      type: Boolean,
      default: false,
    },
    archiveReason: {
      type: String,
    },
    unarchiveReason: {
      type: String,
    },

    // Review Results
    reviewDecision: {
      type: String,
      enum: Object.values(ReviewDecision),
    },
    reviewComments: {
      type: {
        commentsForAuthor: {
          type: String,
          trim: true,
        },
        confidentialCommentsToEditor: {
          type: String,
          trim: true,
        },
      },
      default: {},
    },
    reviewedAt: {
      type: Date,
    },

    payment: {
      status: {
        type: String,
        enum: Object.values(PaymentStatus),
        default: PaymentStatus.NOT_DUE,
      },
      note: { type: String, trim: true },
      updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
      updatedAt: Date,
      history: [
        {
          _id: false,
          status: String,
          note: String,
          updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
          updatedAt: Date,
        },
      ],
    },

    // Audit Trail for Admin Overrides
    overrideHistory: [
      {
        adminId: {
          type: Schema.Types.ObjectId,
          ref: 'User',
        },
        fromStatus: String,
        toStatus: String,
        reason: String,
        timestamp: Date,
        silentUpdate: Boolean,
      },
    ],

    // Timestamps
    createdAt: {
      type: Date,
      default: Date.now,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: false, // Using custom createdAt/updatedAt
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Indexes for performance optimization
ManuscriptSchema.index({ title: 'text', abstract: 'text', keywords: 'text' }); // Full-text search
ManuscriptSchema.index({ status: 1 }); // Filter by status
ManuscriptSchema.index({ submitter: 1, status: 1 }); // User's submissions

// Pre-save hook to update updatedAt timestamp
ManuscriptSchema.pre<IManuscript>('save', function (next) {
  this.updatedAt = new Date();
  next();
});

// Pre-update hook to update updatedAt timestamp
ManuscriptSchema.pre('findOneAndUpdate', function (next) {
  this.set({ updatedAt: new Date() });
  next();
});

// Acceptance by any route, override included, makes the fee due
ManuscriptSchema.pre<IManuscript>('save', function (next) {
  /* eslint-disable no-invalid-this -- mongoose binds the document */
  const accepted =
    this.isModified('status') && this.status === ManuscriptStatus.APPROVED;
  const status = this.payment?.status || PaymentStatus.NOT_DUE;
  if (accepted && status === PaymentStatus.NOT_DUE) {
    this.set('payment.status', PaymentStatus.DUE);
    this.set('payment.updatedAt', new Date());
  }
  /* eslint-enable no-invalid-this */
  next();
});

// Method to check if manuscript can be edited
ManuscriptSchema.methods.canBeEdited = function (this: IManuscript): boolean {
  return [
    ManuscriptStatus.SUBMITTED,
    ManuscriptStatus.MINOR_REVISION,
    ManuscriptStatus.MAJOR_REVISION,
  ].includes(this.status);
};

// Static method to get manuscripts by status
ManuscriptSchema.virtual('assignedReviewerCount', {
  ref: 'Review',
  localField: '_id',
  foreignField: 'manuscript',
  count: true,
});

ManuscriptSchema.statics.getByStatus = function (status: ManuscriptStatus) {
  return this.find({ status })
    .populate('submitter', 'name email')
    .sort({ updatedAt: -1 });
};

export default mongoose.model<IManuscript>(
  'Manuscript',
  ManuscriptSchema,
  'Manuscripts'
);
