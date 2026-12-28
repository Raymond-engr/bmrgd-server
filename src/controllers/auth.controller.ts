import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import User, { UserRole } from '../model/user.model';
import { hasRole, rolesOf } from '../services/account.service';
import tokenService from '../services/token.service';
import { UnauthorizedError } from '../utils/customErrors';
import asyncHandler from '../utils/asyncHandler';
import logger from '../utils/logger';
import { ObjectId } from 'mongoose';

interface IAuthResponse {
  success: boolean;
  accessToken?: string;
  message?: string;
  user?: {
    id: string;
    name?: string;
    email?: string;
    role?: string;
    roles?: string[];
  };
}

// Add a custom Request interface with user property
interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email?: string;
    role: string;
  };
}

// Compared against when there is no account
const NO_ACCOUNT_HASH = bcrypt.hashSync('no account has this password', 10);

class AuthController {
  private login = (role: UserRole) =>
    asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const { email, password } = req.body;
      const valid = typeof email === 'string' && typeof password === 'string';
      let user = null;
      if (valid) user = await User.findOne({ email }).select('+password');

      // A password is always compared, so an unknown email takes as long
      const matches = await bcrypt.compare(
        valid ? password : '',
        user?.password || NO_ACCOUNT_HASH
      );
      if (!user || !matches || !hasRole(user, role)) {
        logger.warn(`Failed ${role} login for email: ${email}`);
        throw new UnauthorizedError(
          'That email and password do not match.'
        );
      }
      if (role !== UserRole.ADMIN && !user.isActive) {
        throw new UnauthorizedError(
          'Your account is not active. Please contact administrator.'
        );
      }

      const tokens = tokenService.generateTokens({
        userId: String(user._id),
        email: user.email,
        role,
        sv: user.sessionVersion || 0,
      });

      user.refreshToken = tokens.refreshToken;
      user.lastLogin = new Date();
      await user.save({ validateModifiedOnly: true });

      tokenService.setRefreshTokenCookie(res, tokens.refreshToken);
      logger.info(`${role} login successful for: ${email}`);

      const response: IAuthResponse = {
        success: true,
        accessToken: tokens.accessToken,
        user: {
          id: (user._id as ObjectId).toString(),
          name: user.name,
          email: user.email,
          role,
          roles: rolesOf(user),
        },
      };

      res.json(response);
    });

  adminLogin = this.login(UserRole.ADMIN);
  authorLogin = this.login(UserRole.AUTHOR);
  reviewerLogin = this.login(UserRole.REVIEWER);

  refreshToken = asyncHandler(
    async (req: Request, res: Response): Promise<void> => {
      const refreshToken = req.cookies?.refreshToken;

      if (!refreshToken) {
        throw new UnauthorizedError('Refresh token is required');
      }

      const decoded = await tokenService.verifyRefreshToken(refreshToken);
      const user = await User.findById(decoded.userId);

      if (!user) {
        throw new UnauthorizedError('User not found');
      }
      if (
        (decoded.sv || 0) !== (user.sessionVersion || 0) ||
        !hasRole(user, decoded.role)
      ) {
        throw new UnauthorizedError('Please sign in again');
      }

      // Include all required properties in the token payload
      const userId = user._id as ObjectId;
      const tokens = await tokenService.rotateRefreshToken(refreshToken, {
        userId: userId.toString(),
        email: user.email,
        role: decoded.role,
        sv: user.sessionVersion || 0,
      });

      user.refreshToken = tokens.refreshToken;
      await user.save({ validateModifiedOnly: true });

      tokenService.setRefreshTokenCookie(res, tokens.refreshToken);

      const response: IAuthResponse = {
        success: true,
        accessToken: tokens.accessToken,
      };

      res.status(200).json(response);
    }
  );

  logout = asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const refreshToken = req.cookies.refreshToken;

    if (refreshToken) {
      try {
        const decoded = await tokenService.verifyRefreshToken(refreshToken);
        await tokenService.blacklistToken(
          refreshToken,
          new Date(decoded.exp! * 1000) // Non-null assertion, as we know it exists after verifyRefreshToken
        );
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error';
        logger.warn('Invalid token during logout:', errorMessage);
      }
    }

    tokenService.clearRefreshTokenCookie(res);

    const response: IAuthResponse = {
      success: true,
      message: 'Logged out successfully',
    };

    res.status(200).json(response);
  });

  // Use the custom request interface
  verifyToken = asyncHandler(
    async (req: Request, res: Response): Promise<void> => {
      const user = (req as AuthenticatedRequest).user;
      const response: IAuthResponse = {
        success: true,
        user: {
          id: (user as any)._id.toString(),
          role: user.role,
          roles: rolesOf(user as any),
        },
      };

      res.status(200).json(response);
    }
  );
}

export default new AuthController();
