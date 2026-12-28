import { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import Manuscript from '../../Manuscript_Submission/models/manuscript.model';
import { NotFoundError } from '../../utils/customErrors';
import asyncHandler from '../../utils/asyncHandler';
import { privateDir } from '../../utils/manuscriptFiles';

type PrivateField =
  | 'copyrightFormName'
  | 'originPdfName'
  | 'originRevisedPdfName';

const send = async (
  res: Response,
  id: string,
  field: PrivateField,
  label: string
) => {
  const manuscript = await Manuscript.findById(id).select(`+${field}`);
  const name = manuscript?.[field];
  const file = name && path.join(privateDir, name);
  if (!manuscript || !file || !fs.existsSync(file)) {
    throw new NotFoundError('File not found');
  }
  res.download(
    file,
    `${manuscript.manuscriptNumber || id}-${label}${path.extname(file)}`
  );
};

class ManuscriptFilesController {
  copyrightForm = asyncHandler(async (req: Request, res: Response) => {
    await send(res, req.params.id, 'copyrightFormName', 'copyright-form');
  });

  original = asyncHandler(async (req: Request, res: Response) => {
    const revised = req.query.version === 'revised';
    await send(
      res,
      req.params.id,
      revised ? 'originRevisedPdfName' : 'originPdfName',
      revised ? 'original-revised' : 'original'
    );
  });
}

export default new ManuscriptFilesController();
