import { Request, Response } from 'express';
import Manuscript, {
  PaymentStatus,
} from '../../Manuscript_Submission/models/manuscript.model';
import { BadRequestError, NotFoundError } from '../../utils/customErrors';
import asyncHandler from '../../utils/asyncHandler';
import logger from '../../utils/logger';

class PaymentController {
  update = asyncHandler(async (req: Request, res: Response) => {
    const adminId = (req as any).user.id;
    const status = req.body.status as PaymentStatus;
    const note: string | undefined = req.body.note?.trim() || undefined;

    // Waiving bypasses the fee, so it needs a reason
    if (status === PaymentStatus.WAIVED && !note) {
      throw new BadRequestError('A note is required to waive the fee.');
    }

    const manuscript = await Manuscript.findById(req.params.id);
    if (!manuscript) {
      throw new NotFoundError('Manuscript not found');
    }

    const change = {
      status,
      note,
      updatedBy: adminId,
      updatedAt: new Date(),
    };
    manuscript.set('payment', {
      ...change,
      history: [...(manuscript.payment?.history || []), change],
    });
    await manuscript.save({ validateModifiedOnly: true });

    logger.info(
      `Admin ${adminId} marked the fee ${status} for manuscript ${req.params.id}`
    );

    res.status(200).json({
      success: true,
      message: 'Payment updated',
      data: { manuscriptId: manuscript._id, payment: manuscript.payment },
    });
  });
}

export default new PaymentController();
