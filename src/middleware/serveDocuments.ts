import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import cleanDocx from '../utils/cleanDocx';
import { documentsDir } from '../utils/manuscriptFiles';
import { BadRequestError, NotFoundError } from '../utils/customErrors';
import logger from '../utils/logger';

const DOCX_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * Stands in front of the static files of /uploads/documents, which reviewers
 * download from. A Word file leaves without the names hidden inside it; the
 * stored file is not changed. An old .doc cannot be cleaned, so it goes as it
 * is, and assertNoNames keeps it from reviewers.
 */
const serveDocuments = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();

  let data: Buffer;
  let extension: string;
  try {
    const name = path.basename(decodeURIComponent(req.path));
    extension = path.extname(name).toLowerCase();
    // Nothing else is stored here, and Windows would open "a.docx." as "a.docx"
    if (extension !== '.docx' && extension !== '.doc') {
      return next(new NotFoundError('File not found'));
    }
    data = await fs.promises.readFile(path.join(documentsDir, name));
  } catch {
    return next(new NotFoundError('File not found'));
  }

  // A .docx under the old ending is still cleaned
  const zipped = data.subarray(0, 2).toString() === 'PK';
  if (extension === '.doc' && !zipped) return next();

  try {
    const clean = await cleanDocx(data);
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.type(DOCX_TYPE).send(clean);
  } catch (error) {
    logger.warn(`Could not clean ${req.path}: ${(error as Error).message}`);
    next(
      new BadRequestError(
        'This file is not a Word document that can be checked for names, so it was not sent.'
      )
    );
  }
};

export default serveDocuments;
