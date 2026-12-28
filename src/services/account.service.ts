// One account can hold several roles. Changes to them go through here.
import crypto from 'crypto';
import User, { IUser, UserRole } from '../model/user.model';
import emailService from './email.service';
import generateSecurePassword from '../utils/passwordGenerator';
import { BadRequestError } from '../utils/customErrors';

export function rolesOf(user: IUser): UserRole[] {
  if (user.roles?.length) return [...user.roles];
  return [user.role];
}

export const hasRole = (user: IUser, role: UserRole) =>
  rolesOf(user).includes(role);

export const addRole = (user: IUser, role: UserRole) => {
  if (!hasRole(user, role)) user.roles = [...rolesOf(user), role];
};

/** Takes a role away. The account goes only when it has no other role. */
export const removeRole = async (user: IUser, role: UserRole) => {
  const rest = rolesOf(user).filter((r) => r !== role);
  if (!rest.length) {
    await user.deleteOne();
    return;
  }
  user.roles = rest;
  [user.role] = rest;
  await user.save({ validateModifiedOnly: true });
};

/**
 * Lets someone in under a role. An account that already has a password keeps it
 * and gets a sign-in link. Otherwise a password is made and emailed.
 */
export const grantSignIn = async (userId: unknown, role: UserRole) => {
  const user = await User.findById(userId).select('+password');
  if (!user) return;

  const password = user.password ? undefined : generateSecurePassword();
  if (password) user.password = password;
  addRole(user, role);
  user.isActive = true;
  user.credentialsSent = true;
  user.credentialsSentAt = new Date();
  await user.save({ validateModifiedOnly: true });

  if (!password) {
    await emailService.sendSignInLinkEmail(user.email, user.name, role);
  } else if (role === UserRole.REVIEWER) {
    await emailService.sendReviewerCredentialsEmail(
      user.email,
      user.name,
      password
    );
  } else {
    await emailService.sendAuthorCredentialsEmail(
      user.email,
      user.name,
      password
    );
  }
};

const THIRTY_DAYS = 2592000000;

export const newInviteToken = () => {
  const token = crypto.randomBytes(32).toString('hex');
  return {
    token,
    hash: crypto.createHash('sha256').update(token).digest('hex'),
    expires: new Date(Date.now() + THIRTY_DAYS),
  };
};

/** Invites a new email, or adds the role to an account that already exists. */
export const inviteToRole = async (email: string, role: UserRole) => {
  const existing = await User.findOne({ email }).select('+password');
  if (existing && hasRole(existing, role)) {
    throw new BadRequestError(`Email already registered as ${role}`);
  }

  if (existing?.password) {
    addRole(existing, role);
    existing.isActive = true;
    existing.invitationStatus = 'added';
    await existing.save({ validateModifiedOnly: true });
    await emailService.sendSignInLinkEmail(
      existing.email,
      existing.name,
      role
    );
    return;
  }

  const invite = newInviteToken();
  const user =
    existing || new User({ email, role, roles: [role], isActive: false });
  addRole(user, role);
  user.inviteToken = invite.hash;
  user.inviteTokenExpires = invite.expires;
  user.invitationStatus = 'pending';
  await user.save({ validateModifiedOnly: true });

  if (role === UserRole.REVIEWER) {
    await emailService.sendReviewerInvitationEmail(email, invite.token);
  } else {
    await emailService.sendAuthorInvitationEmail(email, invite.token);
  }
};

/** An admin adding someone by hand, new to the journal or not. */
export const addToRole = async (
  role: UserRole,
  details: {
    email: string;
    name?: string;
    faculty?: string;
    affiliation?: string;
    orcid?: string;
  }
) => {
  let user = await User.findOne({ email: details.email });
  if (user && hasRole(user, role)) {
    throw new BadRequestError(`Email already registered as ${role}`);
  }
  if (!user) {
    user = new User({ ...details, role, roles: [role] });
  } else {
    // Fill only what the account is missing
    for (const key of ['name', 'faculty', 'affiliation', 'orcid'] as const) {
      if (!user[key] && details[key]) user[key] = details[key]!;
    }
    addRole(user, role);
  }
  user.invitationStatus = 'added';
  await user.save({ validateModifiedOnly: true });
  await grantSignIn(user._id, role);
  return user;
};
