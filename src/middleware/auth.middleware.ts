import { hasRole } from '../services/account.service';
import { Request, Response, NextFunction } from 'express';
import {
  UnauthorizedError,
  ForbiddenError,
  RateLimitError,
} from '../utils/customErrors';
import tokenService from '../services/token.service';
import User, { UserRole } from '../model/user.model';

interface UserPayload {
  userId: string;
  role?: string;
  sv?: number;
}

interface AuthRequest extends Request {
  user?: any;
}

/**
 * The token says which role was signed in as, and the account must still hold
 * it. req.user is a plain copy carrying that role, so nothing can save it.
 */
function authenticate(required?: UserRole) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const token = req.headers.authorization?.split(' ')[1];
      if (!token) {
        throw new UnauthorizedError('Access token required');
      }

      const payload = (await tokenService.verifyAccessToken(
        token
      )) as UserPayload;
      const user = await User.findById(payload.userId);
      if (!user) {
        throw new UnauthorizedError('User not found');
      }
      if ((payload.sv || 0) !== (user.sessionVersion || 0)) {
        throw new UnauthorizedError('Please sign in again');
      }

      const role = payload.role as UserRole;
      if ((required && role !== required) || !hasRole(user, role)) {
        throw new ForbiddenError(
          `Access denied: ${required || 'valid role'} privileges required`
        );
      }
      if (required && required !== UserRole.ADMIN && !user.isActive) {
        throw new UnauthorizedError('Your account is not active');
      }

      req.user = {
        ...user.toObject(),
        _id: user._id,
        id: String(user._id),
        role,
      } as any;
      next();
    } catch (error) {
      next(error);
    }
  };
}

const authenticateAdminToken = authenticate(UserRole.ADMIN);
const authenticateAuthorToken = authenticate(UserRole.AUTHOR);
const authenticateReviewerToken = authenticate(UserRole.REVIEWER);
// Any signed-in user
const authenticateToken = authenticate();

// Check article moderation permissions
const authorizeModeration = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      throw new ForbiddenError('Access denied: Admin privileges required');
    }

    next();
  } catch (error) {
    next(error);
  }
};

// Rate limiting middleware for public endpoints
const rateLimiter = (limit: number, windowMs: number) => {
  const requests = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const ip = req.ip as string;
      const now = Date.now();

      // Clean old requests
      if (requests.has(ip)) {
        const userRequests = requests.get(ip) || [];
        const validRequests = userRequests.filter(
          (timestamp) => now - timestamp < windowMs
        );

        if (validRequests.length >= limit) {
          // 429, not 401: clients treat a 401 as an expired token and start a
          // refresh, so a rate limit must never look like an auth failure.
          throw new RateLimitError('Rate limit exceeded');
        }

        requests.set(ip, [...validRequests, now]);
      } else {
        requests.set(ip, [now]);
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

export {
  authenticateAdminToken,
  authenticateAuthorToken,
  authenticateReviewerToken,
  authenticateToken,
  authorizeModeration,
  rateLimiter,
};
