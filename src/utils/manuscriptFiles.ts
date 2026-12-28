/* global Express */
// Where manuscript files are kept, what they are called and what is accepted.
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  Request,
  Response,
  NextFunction,
  RequestHandler,
} from 'express';
import multer, { FileFilterCallback } from 'multer';
import { BadRequestError } from './customErrors';

/** Served to anyone at /uploads/documents. */
export const documentsDir = path.join(__dirname, '..', 'uploads', 'documents');

/** Never served. Admins download these through signed-in routes. */
export const privateDir = path.join(process.cwd(), 'private-uploads');

export const MANUSCRIPT_TYPES = ['.doc', '.docx'];
export const COPYRIGHT_TYPES = [
  '.doc',
  '.docx',
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
];

// A random name, because the uploaded one can name the author
export const randomName = (originalName: string) =>
  `${randomUUID()}${path.extname(originalName).toLowerCase()}`;

// Checked by extension, which decides how the file is later served
const hasType = (name: string, types: string[]) =>
  types.includes(path.extname(name).toLowerCase());

type UploadRequest = Request & { refusedType?: string };

/**
 * A wrong file is skipped here and reported by checkTypes. Stopping the upload
 * part way would leave the files after it on disk.
 */
export function acceptFiles(typesByField: Record<string, string[]>) {
  return function (
    req: Request,
    file: Express.Multer.File,
    cb: FileFilterCallback
  ) {
    const types = typesByField[file.fieldname] || [];
    const ok = hasType(file.originalname, types);
    if (!ok) {
      (req as UploadRequest).refusedType =
        `Invalid file type. Use ${types.join(', ')}.`;
    }
    cb(null, ok);
  };
}

export function checkTypes(upload: RequestHandler): RequestHandler {
  return (req, res, next) =>
    upload(req, res, (error?: unknown) => {
      const { refusedType } = req as UploadRequest;
      if (error || !refusedType) return next(error);
      next(new BadRequestError(refusedType));
    });
}

export const fileStorage = (dirFor: (...args: [string]) => string) =>
  multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = dirFor(file.fieldname);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, randomName(file.originalname)),
  });

const uploadedFiles = (req: Request): Express.Multer.File[] => [
  ...(req.file ? [req.file] : []),
  ...Object.values(req.files || {}).flat(),
];

/** A refused request must not leave its uploads behind. */
export const removeUploadsIfRefused = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  res.on('finish', () => {
    if (res.statusCode < 400) return;
    for (const file of uploadedFiles(req)) {
      fs.unlink(file.path, () => undefined);
    }
  });
  next();
};

/** Takes a public document off the web and returns its private file name. */
export const moveToPrivate = async (
  url: string
): Promise<string | undefined> => {
  const name = path.basename(url);
  fs.mkdirSync(privateDir, { recursive: true });
  try {
    await fs.promises.rename(
      path.join(documentsDir, name),
      path.join(privateDir, name)
    );
    return name;
  } catch (error: any) {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  }
};

export const adminFileUrl = (manuscriptId: unknown, file: string) =>
  `${process.env.API_URL || 'http://localhost:3000'}/api/v1/admin/manuscripts/${manuscriptId}/${file}`;
