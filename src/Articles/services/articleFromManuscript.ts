import { Types } from 'mongoose';
import Article, { ArticleType } from '../model/article.model';
import type { IManuscript } from '../../Manuscript_Submission/models/manuscript.model';
import logger from '../../utils/logger';
import authorRecord from './authorRecord';

/**
 * Creates the unpublished article for an approved manuscript, once.
 * Volume, issue and the final PDF are chosen at publishing.
 */
const createArticleFromManuscript = async (
  manuscript: IManuscript
): Promise<void> => {
  const manuscriptId = manuscript._id as Types.ObjectId;

  if (await Article.exists({ manuscriptId })) {
    logger.info(
      `Article already exists for manuscript ${manuscriptId}, skipping creation`
    );
    return;
  }

  try {
    await Article.create({
      title: manuscript.title,
      abstract: manuscript.abstract,
      keywords: manuscript.keywords,
      articleType: manuscript.articleType || ArticleType.RESEARCH,
      pdfFile: manuscript.revisedPdfFile || manuscript.pdfFile,
      author: manuscript.submitter,
      coAuthors: manuscript.coAuthors,
      ...authorRecord(manuscript.authorsAsEntered || []),
      manuscriptId,
      publicationOptions: {
        doiEnabled: false,
        internetArchiveEnabled: false,
        emailNotificationEnabled: false,
      },
    });
    logger.info(`Article created from manuscript ${manuscriptId}`);
  } catch (error: any) {
    // Another request created it first
    if (error.code !== 11000) throw error;
    logger.warn(`Article already exists for manuscript ${manuscriptId}`);
  }
};

export default createArticleFromManuscript;
