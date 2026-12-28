// The size label and first-page picture the public site shows beside a PDF.
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import type { IArticle } from '../model/article.model';
import logger from '../../utils/logger';

/** src/uploads in development, dist/uploads once built. Both are served. */
const uploadsDir = path.join(__dirname, '..', '..', 'uploads');
const pagesDir = path.join(uploadsDir, 'article_pages');

/** Wide enough for the magnifying lens on the home page. */
const IMAGE_WIDTH = 1200;
const MAX_IMAGE_HEIGHT = 2400;

const apiUrl = () => process.env.API_URL || 'http://localhost:3000';

/** The file behind an /uploads address, whichever host it was saved under. */
export const uploadedFilePath = (url: string): string | undefined => {
  const at = url.indexOf('/uploads/');
  if (at < 0) return undefined;
  const file = path.join(uploadsDir, url.slice(at + '/uploads/'.length));
  return file.startsWith(uploadsDir + path.sep) ? file : undefined;
};

export const sizeLabel = (bytes: number): string => {
  if (bytes >= 999_500) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
};

const renderFirstPage = async (data: Buffer): Promise<Buffer> => {
  // Loaded on first use: both are large, and only publishing needs them
  const { createCanvas } = await import('@napi-rs/canvas');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const root = path.dirname(require.resolve('pdfjs-dist/package.json'));

  const task = getDocument({
    data: new Uint8Array(data),
    standardFontDataUrl: `${root}/standard_fonts/`,
    cMapUrl: `${root}/cmaps/`,
    wasmUrl: `${root}/wasm/`,
    iccUrl: `${root}/iccs/`,
    verbosity: 0,
  });

  try {
    const page = await (await task.promise).getPage(1);
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(IMAGE_WIDTH / width, MAX_IMAGE_HEIGHT / height),
    });
    const canvas = createCanvas(
      Math.round(viewport.width),
      Math.round(viewport.height)
    );
    await page.render({ canvas: canvas as any, viewport }).promise;
    return await canvas.encode('jpeg', 85);
  } finally {
    await task.destroy();
  }
};

export const removePageImage = async (url?: string): Promise<void> => {
  const file = url && uploadedFilePath(url);
  if (file) await fs.promises.rm(file, { force: true });
};

/**
 * Sets pdfSize and firstPageImage from the article's PDF, without saving.
 * A PDF that can't be read leaves them empty, and the site copes without.
 */
export const describePdf = async (article: IArticle): Promise<void> => {
  const oldImage = article.firstPageImage;
  article.pdfSize = undefined;
  article.firstPageImage = undefined;

  try {
    const file = uploadedFilePath(article.pdfFile);
    if (!file) throw new Error('The PDF is not an uploaded file');
    const data = await fs.promises.readFile(file);
    article.pdfSize = sizeLabel(data.length);

    const image = await renderFirstPage(data);
    const name = `${randomUUID()}.jpg`;
    await fs.promises.mkdir(pagesDir, { recursive: true });
    await fs.promises.writeFile(path.join(pagesDir, name), image);
    article.firstPageImage = `${apiUrl()}/uploads/article_pages/${name}`;
  } catch (error) {
    logger.error(`Could not describe the PDF of article ${article._id}:`, error);
  }

  await removePageImage(oldImage).catch((error) =>
    logger.error(`Could not delete an old page image: ${error}`)
  );
};
