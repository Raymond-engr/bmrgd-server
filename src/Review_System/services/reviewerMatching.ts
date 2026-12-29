// Who may review a paper, and who should.
import { Types } from 'mongoose';
import User, { IUser, UserRole } from '../../model/user.model';
import type { IManuscript } from '../../Manuscript_Submission/models/manuscript.model';
import Review, { ReviewStatus } from '../models/review.model';
import { hasRole } from '../../services/account.service';
import { fieldDepartments } from '../../utils/facultyContent';
import { BadRequestError } from '../../utils/customErrors';

const LIST_FIELDS =
  'name email role roles faculty assignedFaculty affiliation phoneNumber areaOfSpecialization';

const plain = (text?: string) =>
  (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9, ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// `faculty` holds a department, sometimes written "Faculty, Department"
const department = (user: IUser) =>
  plain(user.faculty)
    .split(',')
    .pop()!
    .replace(/^\s*(department of )?/, '')
    .trim();

/** The field an admin set, or else the one that lists the department. */
const field = (user: IUser) =>
  user.assignedFaculty ||
  Object.keys(fieldDepartments).find((name) =>
    fieldDepartments[name].some((d) => plain(d) === department(user))
  );

const sameInstitution = (a: IUser, b: IUser) => {
  const [x, y] = [a, b].map((u) => plain(u.affiliation).replace(/,/g, ''));
  return !!x && !!y && (x.includes(y) || y.includes(x));
};

const colleagues = (a: IUser, b: IUser) =>
  !!department(a) && department(a) === department(b) && sameInstitution(a, b);

const notes = (
  reviewer: IUser,
  author: IUser | null,
  manuscript: IManuscript
) => ({
  sameField: !!author && !!field(author) && field(author) === field(reviewer),
  // By the account, or by what was typed on this paper: people move
  sameDepartment:
    (!!author && colleagues(author, reviewer)) ||
    (!!manuscript.authorsAsEntered?.[0] &&
      colleagues(manuscript.authorsAsEntered[0] as any as IUser, reviewer)),
  coAuthor: manuscript.coAuthors.some((id: any) =>
    (id._id || id).equals(reviewer._id)
  ),
});

const authorId = (manuscript: IManuscript) =>
  ((manuscript.submitter as any)._id || manuscript.submitter) as Types.ObjectId;

const assignedTo = async (manuscript: IManuscript) =>
  (await Review.find({ manuscript: manuscript._id })).map((r) => r.reviewer);

/** For manual assignment: everyone who can be given the paper, with notes. */
export const listCandidates = async (manuscript: IManuscript) => {
  const author = await User.findById(authorId(manuscript));
  const users = await User.find({
    roles: { $in: [UserRole.REVIEWER, UserRole.ADMIN] },
    isActive: true,
    _id: { $nin: [...(await assignedTo(manuscript)), authorId(manuscript)] },
  }).select(LIST_FIELDS);

  return users.map((user) => ({
    ...user.toObject(),
    ...notes(user, author, manuscript),
  }));
};

/**
 * For automatic assignment: same field first, then the lightest workload.
 * Never the author, a co-author or a colleague in the author's department.
 */
export const pickReviewers = async (
  manuscript: IManuscript,
  count: number
): Promise<IUser[]> => {
  const author = await User.findById(authorId(manuscript));
  const users = await User.find({
    roles: UserRole.REVIEWER,
    isActive: true,
    invitationStatus: { $in: ['accepted', 'added'] },
    _id: { $nin: [...(await assignedTo(manuscript)), authorId(manuscript)] },
  });
  const workloads = await Review.aggregate([
    { $match: { reviewer: { $in: users.map((u) => u._id) } } },
    {
      $group: {
        _id: '$reviewer',
        total: { $sum: 1 },
        open: {
          $sum: {
            $cond: [{ $eq: ['$status', ReviewStatus.COMPLETED] }, 0, 1],
          },
        },
      },
    },
  ]);
  const load = new Map(workloads.map((w) => [String(w._id), w]));

  return users
    .map((user) => ({
      user,
      ...notes(user, author, manuscript),
      open: load.get(String(user._id))?.open || 0,
      total: load.get(String(user._id))?.total || 0,
    }))
    .filter((c) => !c.coAuthor && !c.sameDepartment)
    .sort(
      (a, b) =>
        Number(b.sameField) - Number(a.sameField) ||
        a.open - b.open ||
        a.total - b.total ||
        String(a.user._id).localeCompare(String(b.user._id))
    )
    .slice(0, count)
    .map((c) => c.user);
};

/** A reviewer who is not an admin gets a file only if it names no one. */
export const assertNoNames = (
  manuscript: IManuscript,
  reviewer: IUser | null,
  confirmNoNames?: unknown
) => {
  if (reviewer && hasRole(reviewer, UserRole.ADMIN)) return;
  // Not something an editor can confirm: what an old .doc hides stays hidden
  if (/\.doc$/i.test(manuscript.revisedPdfFile || manuscript.pdfFile || '')) {
    throw new BadRequestError(
      'An old .doc file can name its author in ways that cannot be removed. Upload a .docx copy without names before assigning a reviewer.'
    );
  }
  if (confirmNoNames === true) return;
  // Set when the admin uploads an edited copy of the file reviewers will get
  let copy = manuscript.originPdfFile;
  if (manuscript.revisedPdfFile) copy = manuscript.originRevisedPdfFile;
  if (!copy) {
    throw new BadRequestError(
      'Upload a copy without names before assigning a reviewer, or confirm that the file has none.'
    );
  }
};

/** The only two people who are refused. */
export const assertCanAssign = (
  manuscript: IManuscript,
  reviewer: IUser,
  assigned: Types.ObjectId[]
) => {
  const id = reviewer._id as Types.ObjectId;
  if (id.equals(authorId(manuscript))) {
    throw new BadRequestError('The author cannot review their own paper.');
  }
  if (assigned.some((r) => r.equals(id))) {
    throw new BadRequestError(
      'This reviewer is already assigned to this manuscript.'
    );
  }
};
