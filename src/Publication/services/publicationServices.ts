import agenda from '../../config/agenda';
import { BadRequestError } from '../../utils/customErrors';

export interface PublicationOptions {
  doiEnabled: boolean;
  internetArchiveEnabled: boolean;
  emailNotificationEnabled: boolean;
}

/** Which optional services have their credentials in .env. */
export const availableServices = () => {
  const has = (...names: string[]) => names.every((n) => !!process.env[n]);
  return {
    doi: has('CROSSREF_USERNAME', 'CROSSREF_PASSWORD', 'CROSSREF_DOI_PREFIX'),
    internetArchive: has(
      'INTERNET_ARCHIVE_ACCESS_KEY',
      'INTERNET_ARCHIVE_SECRET_KEY'
    ),
    notifications: has('SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM'),
  };
};

// Multipart bodies send "false" as a string, which would otherwise count as true
const isOn = (value: unknown) => value === true || value === 'true';

/** Reads the per-paper choices and refuses any service that is off. */
export const readPublicationOptions = (
  body: Record<string, unknown>
): PublicationOptions => {
  const options = {
    doiEnabled: isOn(body.doiEnabled),
    internetArchiveEnabled: isOn(body.internetArchiveEnabled),
    emailNotificationEnabled: isOn(body.emailNotificationEnabled),
  };
  const on = availableServices();
  const off = [
    // A custom DOI needs no registration
    options.doiEnabled && !body.customDOI && !on.doi && 'DOI registration',
    options.internetArchiveEnabled &&
      !on.internetArchive &&
      'Internet Archive upload',
    options.emailNotificationEnabled &&
      !on.notifications &&
      'new-paper emails',
  ].filter(Boolean);

  if (off.length) {
    throw new BadRequestError(
      `Not set up yet: ${off.join(', ')}. Turn it off to publish.`
    );
  }
  return options;
};

export const schedulePublicationJobs = async (
  articleId: string,
  pdfPath: string,
  options: PublicationOptions,
  hasCustomDOI: boolean
): Promise<void> => {
  // Metadata for indexing always runs
  await agenda.now('generate-indexing-metadata', { articleId });

  if (options.doiEnabled && !hasCustomDOI) {
    await agenda.now('register-doi', { articleId, pdfPath });
  }
  if (options.internetArchiveEnabled) {
    await agenda.now('upload-to-archive', { articleId, pdfPath });
  }
  if (options.emailNotificationEnabled) {
    await agenda.now('send-publication-notification', { articleId });
  }
};
