import { Request, Response } from 'express';
import asyncHandler from '../utils/asyncHandler';
import emailService, { ContactMessage } from '../services/email.service';
import { BadRequestError } from '../utils/customErrors';

// What each topic needs besides name, email and message
const NEEDED: Record<ContactMessage['topic'], (keyof ContactMessage)[]> = {
  my_paper: ['manuscriptNumber'],
  correction: ['paperTitle'],
  review: ['field', 'institution'],
  collaboration: ['institution'],
};

class ContactController {
  send = asyncHandler(async (req: Request, res: Response) => {
    const message = req.body as ContactMessage & { website?: string };

    // Only a bot fills the hidden field. It is told nothing.
    if (!message.website) {
      const missing = NEEDED[message.topic].find(
        (key) => !String(message[key] || '').trim()
      );
      if (missing) {
        throw new BadRequestError(`${missing} is required for this topic.`);
      }
      // Nothing is stored, so a failed send must reach the sender
      await emailService.sendContactEmail(message);
    }

    res.status(200).json({ success: true, message: 'Your message was sent.' });
  });
}

export default new ContactController();
