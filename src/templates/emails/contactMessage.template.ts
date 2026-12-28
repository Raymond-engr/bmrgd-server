import { commonStyles, commonFooter } from './styles';
import { escapeHtml } from '../../utils/escapeHtml';

export const contactMessageTemplate = (
  heading: string,
  details: [string, string | undefined][],
  message: string
): string => `
<html>
<head>
    <style type="text/css">
        ${commonStyles}
    </style>
</head>
<body>
    <div class="header">
        <h1>${heading}</h1>
    </div>

    <div class="content">
        ${details
    .filter(([, value]) => value?.trim())
    .map(
      ([label, value]) =>
        `<p><strong>${label}:</strong> ${escapeHtml(value!.trim())}</p>`
    )
    .join('')}
        <p>${escapeHtml(message.trim()).replace(/\r?\n/g, '<br>')}</p>
    </div>

    ${commonFooter}
</body>
</html>
`;
