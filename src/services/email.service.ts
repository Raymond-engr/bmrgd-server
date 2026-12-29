/* eslint-disable max-lines */
import { escapeHtml } from '../utils/escapeHtml';
import { publicationFee } from '../templates/emails/publicationFee';
import { contactMessageTemplate } from '../templates/emails/contactMessage.template';
import { passwordResetTemplate } from '../templates/emails/passwordReset.template';
import { signInLinkTemplate } from '../templates/emails/signInLink.template';
import nodemailer, { Transporter } from 'nodemailer';
import logger from '../utils/logger';
import validateEnv from '../utils/validateEnv';
import { ManuscriptStatus } from '../Manuscript_Submission/models/manuscript.model';
import {
  overdueReviewTemplate,
  reviewDueTemplate,
  reconciliationAssignmentTemplate,
  reviewAssignmentTemplate,
  manuscriptNotificationTemplate,
  submissionConfirmationTemplate,
  reviewerInvitationTemplate,
  reviewerCredentialsTemplate,
  manuscriptStatusUpdateTemplate,
  manuscriptArchiveNotificationTemplate,
  authorInvitationTemplate,
  authorCredentialsTemplate,
  subscriptionConfirmationTemplate,
  newArticleNotificationTemplate,
  reviewCommunicatedTemplate,
} from '../templates/emails';

validateEnv();

export interface ContactMessage {
  topic: 'my_paper' | 'correction' | 'review' | 'collaboration';
  name: string;
  email: string;
  message: string;
  manuscriptNumber?: string;
  paperTitle?: string;
  field?: string;
  institution?: string;
}

const CONTACT_TOPICS: Record<ContactMessage['topic'], string> = {
  my_paper: 'About my paper',
  correction: 'Correction to a paper',
  review: 'Offer to review',
  collaboration: 'Collaboration',
};

function numberedSubject(subject: string, number?: string): string {
  if (!number) return subject;
  return `${subject} (${number})`;
}

function numberedBody(html: string, number?: string): string {
  if (!number) return html;
  return html.replace(
    /<div class="content">/,
    `$&\n        <p>Manuscript number: <strong>${number}</strong></p>`
  );
}

class EmailService {
  private transporter: Transporter;
  private frontendUrl: string;
  private emailFrom: string;

  constructor() {
    if (
      !process.env.SMTP_HOST ||
      !process.env.SMTP_USER ||
      !process.env.SMTP_PASS
    ) {
      throw new Error(
        'SMTP configuration must be defined in environment variables'
      );
    }

    this.transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '465'),
      secure: true,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    this.frontendUrl = process.env.FRONTEND_URL || '';
    this.emailFrom = process.env.EMAIL_FROM || '';

    if (!this.frontendUrl || !this.emailFrom) {
      throw new Error(
        'FRONTEND_URL and EMAIL_FROM must be defined in environment variables'
      );
    }
  }

  private getManuscriptStatusUpdateSubject(status: ManuscriptStatus): string {
    if (status === ManuscriptStatus.APPROVED) {
      return 'Your paper has been accepted';
    } else if (status === ManuscriptStatus.REJECTED) {
      return 'Decision on your paper';
    }
    return 'The status of your paper has changed';
  }

  async sendSubmissionConfirmationEmail(
    to: string,
    name: string,
    manuscriptTitle: string,
    isRevision = false,
    manuscriptNumber?: string
  ): Promise<void> {
    const safeName = escapeHtml(name);
    const safeTitle = escapeHtml(manuscriptTitle);
    const subject = isRevision
      ? 'We have received your revised paper'
      : 'We have received your paper';
    const loginUrl = `${this.frontendUrl}/author/login`;

    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to,
        subject: numberedSubject(subject, manuscriptNumber),
        html: numberedBody(
          submissionConfirmationTemplate(
            safeName,
            safeTitle,
            loginUrl,
            isRevision
          ),
          manuscriptNumber
        ),
      });
      logger.info(`Submission confirmation email sent to: ${to}`);
    } catch (error) {
      logger.error(
        'Failed to send submission confirmation email:',
        error instanceof Error ? error.message : 'Unknown error'
      );
      throw error; // Re-throw the error to be caught by the controller
    }
  }

  async sendManuscriptStatusUpdateEmail(
    to: string,
    name: string,
    projectTitle: string,
    status: ManuscriptStatus,
    feedbackComments?: string,
    manuscriptNumber?: string,
    paymentStatus?: string
  ): Promise<void> {
    const safeName = escapeHtml(name);
    const safeTitle = escapeHtml(projectTitle);
    const safeComments = escapeHtml(feedbackComments);
    // No fee is asked for when it is already settled
    const fee =
      status === ManuscriptStatus.APPROVED &&
      paymentStatus !== 'paid' &&
      paymentStatus !== 'waived';
    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        // The receipt comes back as a reply
        replyTo: fee ? process.env.SUPPORT_EMAIL : undefined,
        to: to,
        subject: numberedSubject(
          this.getManuscriptStatusUpdateSubject(status),
          manuscriptNumber
        ),
        html: numberedBody(
          manuscriptStatusUpdateTemplate(
            safeName,
            safeTitle,
            status,
            undefined,
            safeComments,
            fee ? publicationFee(manuscriptNumber) : ''
          ),
          manuscriptNumber
        ),
      });
      logger.info(
        `Manuscript status update email sent to: ${to} for manuscript ${projectTitle}`
      );
    } catch (error) {
      logger.error(
        `Failed to send manuscript status update email to ${to} for manuscript ${projectTitle}:`,
        error instanceof Error ? error.message : 'Unknown error'
      );
      throw error;
    }
  }

  async sendContactEmail(contact: ContactMessage): Promise<void> {
    const topic = CONTACT_TOPICS[contact.topic];
    await this.transporter.sendMail({
      from: this.emailFrom,
      to: process.env.SUPPORT_EMAIL,
      replyTo: { name: contact.name, address: contact.email },
      subject: `Website message: ${topic}`,
      html: contactMessageTemplate(
        topic,
        [
          ['Name', contact.name],
          ['Email', contact.email],
          ['Manuscript number', contact.manuscriptNumber],
          ['Paper title', contact.paperTitle],
          ['Field', contact.field],
          ['Institution', contact.institution],
        ],
        contact.message
      ),
    });
    logger.info(`Contact message sent: ${contact.topic}`);
  }

  async sendReviewAssignmentEmail(
    email: string,
    manuscriptTitle: string,
    dueDate: Date,
    manuscriptNumber?: string
  ): Promise<void> {
    const safeTitle = escapeHtml(manuscriptTitle);
    const reviewUrl = `${this.frontendUrl}/reviewer/assignments`;

    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to: email,
        subject: numberedSubject('A paper for you to review', manuscriptNumber),
        html: numberedBody(
          reviewAssignmentTemplate(safeTitle, reviewUrl, dueDate),
          manuscriptNumber
        ),
      });
      logger.info(`Review assignment email sent to reviewer: ${email}`);
    } catch (error) {
      logger.error(
        'Failed to send review assignment email:',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  async sendReviewDueNotification(
    email: string,
    reviewerName: string,
    manuscriptTitle: string,
    dueDate: Date,
    manuscriptNumber?: string
  ): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to: email,
        subject: numberedSubject('Your review is due', manuscriptNumber),
        html: numberedBody(
          reviewDueTemplate(
            escapeHtml(reviewerName),
            escapeHtml(manuscriptTitle),
            `${this.frontendUrl}/reviewer/dashboard`,
            dueDate
          ),
          manuscriptNumber
        ),
      });
      logger.info(`Review due reminder sent to: ${email}`);
    } catch (error) {
      logger.error(
        'Failed to send review due reminder:',
        error instanceof Error ? error.message : 'Unknown error'
      );
      throw error;
    }
  }

  async sendOverdueReviewNotification(
    email: string,
    reviewerName: string,
    manuscriptTitle: string,
    reminderType: '1_WEEK' | '2_WEEKS',
    manuscriptNumber?: string
  ): Promise<void> {
    const safeName = escapeHtml(reviewerName);
    const safeTitle = escapeHtml(manuscriptTitle);
    const reviewUrl = `${this.frontendUrl}/reviewer/dashboard`;

    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to: email,
        subject: numberedSubject('Your review is overdue', manuscriptNumber),
        html: numberedBody(
          overdueReviewTemplate(safeName, safeTitle, reviewUrl, reminderType),
          manuscriptNumber
        ),
      });
      logger.info(`Overdue review notification sent to: ${email}`);
    } catch (error) {
      logger.error(
        'Failed to send overdue review notification:',
        error instanceof Error ? error.message : 'Unknown error'
      );
      throw error;
    }
  }

  async sendReviewerInvitationEmail(
    email: string,
    token: string
  ): Promise<void> {
    const inviteUrl = `${this.frontendUrl}/accept-reviewer-invite/${token}`;

    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to: email,
        subject: 'Invitation to Become a Reviewer',
        html: reviewerInvitationTemplate(inviteUrl),
      });
      logger.info(`Reviewer invitation email sent to: ${email}`);
    } catch (error) {
      logger.error(
        'Failed to send reviewer invitation email:',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  async sendReviewerCredentialsEmail(
    email: string,
    name: string,
    password: string
  ): Promise<void> {
    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safePassword = escapeHtml(password);
    const loginUrl = `${this.frontendUrl}/reviewer/login`;

    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to: email,
        subject: 'Your reviewer sign-in details',
        html: reviewerCredentialsTemplate(safeName, safeEmail, safePassword, loginUrl),
      });
      logger.info(`Reviewer credentials email sent to: ${email}`);
    } catch (error) {
      logger.error(
        'Failed to send reviewer credentials email:',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  async sendPasswordResetEmail(email: string, token: string): Promise<void> {
    await this.transporter.sendMail({
      from: this.emailFrom,
      to: email,
      subject: 'Choose a new password',
      html: passwordResetTemplate(`${this.frontendUrl}/reset-password/${token}`),
    });
  }

  async sendSignInLinkEmail(
    email: string,
    name: string,
    role: string
  ): Promise<void> {
    const safeName = escapeHtml(name);
    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to: email,
        subject: 'Sign in to BMRGD-Biomedical Journal',
        html: signInLinkTemplate(
          safeName,
          role,
          `${this.frontendUrl}/${role}/login`,
          `${this.frontendUrl}/forgot-password`
        ),
      });
      logger.info(`Sign-in link sent to: ${email}`);
    } catch (error) {
      logger.error(
        'Failed to send sign-in link:',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  async sendAuthorInvitationEmail(email: string, token: string): Promise<void> {
    const inviteUrl = `${this.frontendUrl}/accept-author-invite/${token}`;

    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to: email,
        subject: 'Invitation to Join as an Author',
        html: authorInvitationTemplate(inviteUrl),
      });
      logger.info(`Author invitation email sent to: ${email}`);
    } catch (error) {
      logger.error(
        'Failed to send author invitation email:',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  async sendAuthorCredentialsEmail(
    email: string,
    name: string,
    password: string
  ): Promise<void> {
    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safePassword = escapeHtml(password);
    const loginUrl = `${this.frontendUrl}/author/login`;

    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to: email,
        subject: 'Your author sign-in details',
        html: authorCredentialsTemplate(safeName, safeEmail, safePassword, loginUrl),
      });
      logger.info(`Author credentials email sent to: ${email}`);
    } catch (error) {
      logger.error(
        'Failed to send author credentials email:',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  async sendReconciliationAssignmentEmail(
    email: string,
    reviewerName: string,
    manuscriptTitle: string,
    dueDate: Date
  ): Promise<void> {
    const safeName = escapeHtml(reviewerName);
    const safeTitle = escapeHtml(manuscriptTitle);
    const reviewUrl = `${this.frontendUrl}/reviewer/dashboard`;

    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to: email,
        subject: 'Reconciliation Review Assignment',
        html: reconciliationAssignmentTemplate(
          safeName,
          safeTitle,
          reviewUrl,
          dueDate
        ),
      });
      logger.info(`Reconciliation assignment email sent to: ${email}`);
    } catch (error) {
      logger.error(
        'Failed to send reconciliation assignment email:',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  async sendSubscriptionConfirmationEmail(
    email: string,
    unsubscribeToken: string
  ): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to: email,
        subject: 'You will now get new-paper alerts',
        html: subscriptionConfirmationTemplate(email, unsubscribeToken),
      });
      logger.info(`Subscription confirmation email sent to: ${email}`);
    } catch (error) {
      logger.error(
        'Failed to send subscription confirmation email:',
        error instanceof Error ? error.message : 'Unknown error'
      );
      throw error;
    }
  }

  async sendNewArticleNotification(
    email: string,
    articleTitle: string,
    authorName: string,
    articleId: string,
    unsubscribeToken: string
  ): Promise<void> {
    const safeTitle = escapeHtml(articleTitle);
    const safeAuthor = escapeHtml(authorName);
    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to: email,
        subject: `New paper: ${articleTitle}`,
        html: newArticleNotificationTemplate(
          safeTitle,
          safeAuthor,
          articleId,
          unsubscribeToken
        ),
      });
      logger.info(`New article notification sent to: ${email}`);
    } catch (error) {
      logger.error(
        'Failed to send new article notification:',
        error instanceof Error ? error.message : 'Unknown error'
      );
      throw error;
    }
  }

  async sendManuscriptArchiveNotificationEmail(
    to: string,
    name: string,
    manuscriptTitle: string,
    isArchived: boolean,
    reason?: string,
    manuscriptNumber?: string
  ): Promise<void> {
    const safeName = escapeHtml(name);
    const safeTitle = escapeHtml(manuscriptTitle);
    const safeReason = escapeHtml(reason);
    const subject = isArchived
      ? 'Your paper has been archived'
      : 'Your paper has been restored';

    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to,
        subject: numberedSubject(subject, manuscriptNumber),
        html: numberedBody(
          manuscriptArchiveNotificationTemplate(
            safeName,
            safeTitle,
            isArchived,
            safeReason
          ),
          manuscriptNumber
        ),
      });
      logger.info(
        `${isArchived ? 'Archive' : 'Unarchive'} notification email sent to: ${to} for manuscript ${manuscriptTitle}`
      );
    } catch (error) {
      logger.error(
        `Failed to send ${isArchived ? 'archive' : 'unarchive'} notification email to ${to} for manuscript ${manuscriptTitle}:`,
        error instanceof Error ? error.message : 'Unknown error'
      );
      throw error;
    }
  }

  // sendDynamicEmail method signature
  async sendDynamicEmail(
    to: string,
    subject: string,
    htmlContent: string,
    attachments?: Array<{ filename: string; path: string; contentType: string }>
  ): Promise<void> {
    try {
      const mailOptions: any = {
        from: this.emailFrom,
        to,
        subject,
        html: htmlContent,
      };

      // Add attachments if provided
      if (attachments && attachments.length > 0) {
        mailOptions.attachments = attachments.map((att) => ({
          filename: att.filename,
          path: att.path,
          contentType: att.contentType,
        }));
      }

      await this.transporter.sendMail(mailOptions);
      logger.info(
        `Dynamic email sent to: ${to}${attachments?.length ? ` with ${attachments.length} attachment(s)` : ''}`
      );
    } catch (error) {
      logger.error(
        'Failed to send dynamic email:',
        error instanceof Error ? error.message : 'Unknown error'
      );
      throw error;
    }
  }

  async sendReviewCommunicatedEmail(
    to: string,
    name: string,
    manuscriptTitle: string,
    allowRevision: boolean,
    manuscriptNumber?: string,
    revisionType?: 'minor' | 'major'
  ): Promise<void> {
    const safeName = escapeHtml(name);
    const safeTitle = escapeHtml(manuscriptTitle);
    const loginUrl = `${this.frontendUrl}/author/login`;
    try {
      await this.transporter.sendMail({
        from: this.emailFrom,
        to,
        subject: numberedSubject(
          'Reviewers\' comments on your paper',
          manuscriptNumber
        ),
        html: numberedBody(
          reviewCommunicatedTemplate(
            safeName,
            safeTitle,
            loginUrl,
            allowRevision,
            revisionType
          ),
          manuscriptNumber
        ),
      });
      logger.info(`Review communicated email sent to: ${to}`);
    } catch (error) {
      logger.error(
        'Failed to send review communicated email:',
        error instanceof Error ? error.message : 'Unknown error'
      );
      throw error;
    }
  }
}

export default new EmailService();
