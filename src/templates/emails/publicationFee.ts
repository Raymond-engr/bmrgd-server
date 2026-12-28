import { escapeHtml } from '../../utils/escapeHtml';

/** A value from .env, which may run over several lines. */
const account = (label: string, value?: string) => {
  if (!value?.trim()) return '';
  const lines = escapeHtml(value.trim()).replace(/\r?\n/g, '<br>');
  return `<div class="credentials"><p><strong>${label}</strong><br>${lines}</p></div>`;
};

/** What the author is asked to pay once a paper is accepted. */
export const publicationFee = (manuscriptNumber?: string): string => {
  const accounts = [
    account('Paying in naira', process.env.PAYMENT_DETAILS_NGN),
    account('Paying in dollars', process.env.PAYMENT_DETAILS_USD),
  ];
  let missing = '';
  if (accounts.includes('')) {
    missing = '<p>The editors will send you the payment details.</p>';
  }
  let reference = 'your manuscript number';
  if (manuscriptNumber) {
    reference += `, <strong>${manuscriptNumber}</strong>,`;
  }

  return `
        <p>A publication fee is now due: <strong>₦60,000</strong> for authors in Nigeria, or <strong>$150</strong> for authors abroad.</p>
        ${accounts.join('')}
        ${missing}
        <p>Please use ${reference} as the payment reference, and reply to this email with your receipt.</p>
    `;
};
