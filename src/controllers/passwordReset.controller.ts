import { Request, Response } from 'express';
import crypto from 'crypto';
import User, { UserRole } from '../model/user.model';
import emailService from '../services/email.service';
import { rolesOf } from '../services/account.service';
import { BadRequestError, GoneError } from '../utils/customErrors';
import asyncHandler from '../utils/asyncHandler';
import logger from '../utils/logger';

const SENT =
  'If that email has an account, we have sent a link to choose a new password.';
const EXPIRED = 'This link has expired or has already been used.';

const ONE_HOUR = 3600000;

const hashOf = (token: unknown) =>
  crypto.createHash('sha256').update(String(token)).digest('hex');

const liveToken = (token: unknown) => ({
  resetTokenHash: hashOf(token),
  resetTokenExpires: { $gt: new Date() },
});

class PasswordResetController {
  forgot = asyncHandler(async (req: Request, res: Response) => {
    const { email } = req.body;
    let user = null;
    if (typeof email === 'string') {
      user = await User.findOne({ email: email.trim() });
    }

    // Authors and reviewers only
    if (user?.isActive && !rolesOf(user).includes(UserRole.ADMIN)) {
      const token = crypto.randomBytes(32).toString('hex');
      await User.updateOne(
        { _id: user._id },
        {
          resetTokenHash: hashOf(token),
          resetTokenExpires: new Date(Date.now() + ONE_HOUR),
        }
      );
      // Not awaited, so the reply takes as long whether or not there is an account
      emailService
        .sendPasswordResetEmail(user.email, token)
        .catch((error) =>
          logger.error('Failed to send password reset email:', error.message)
        );
    }

    res.status(200).json({ success: true, message: SENT });
  });

  check = asyncHandler(async (req: Request, res: Response) => {
    if (!(await User.exists(liveToken(req.params.token)))) {
      throw new GoneError(EXPIRED);
    }
    res.status(200).json({ success: true });
  });

  reset = asyncHandler(async (req: Request, res: Response) => {
    const { token, password } = req.body;
    if (typeof password !== 'string' || password.length < 8) {
      throw new BadRequestError('Use eight characters or more.');
    }

    // Spends the link in one step, and ends every session of the account
    const user = await User.findOneAndUpdate(
      liveToken(token),
      {
        $unset: {
          resetTokenHash: 1,
          resetTokenExpires: 1,
          refreshToken: 1,
        },
        $inc: { sessionVersion: 1 },
      },
      { new: true }
    );
    if (!user) throw new GoneError(EXPIRED);

    user.password = password;
    await user.save({ validateModifiedOnly: true });
    logger.info(`Password reset for user ${user._id}`);

    res.status(200).json({ success: true, message: 'Password changed.' });
  });
}

export default new PasswordResetController();
