import { commonStyles, commonFooter } from './styles';

export const submissionConfirmationTemplate = (
  name: string,
  title: string,
  loginUrl: string,
  isRevision = false
): string => {
  const subject = isRevision
    ? 'Manuscript Revision Confirmation'
    : 'Manuscript Submission Confirmation';
  const body = isRevision
    ? `<p>Thank you for submitting your revised manuscript titled <strong class="highlight">"${title}"</strong>.</p><p>We have received it.</p>`
    : `<p>Thank you for submitting your manuscript titled <strong class="highlight">"${title}"</strong>.</p><p>We have received it. The editors will read it and write to you when there is news.</p>`;

  const loginInfo = isRevision
    ? `<p>You can check the status of your submission by logging into your account: <a href="${loginUrl}" class="button">Login</a></p>`
    : '';

  return `
<html>
<head>
    <style type="text/css">
        ${commonStyles}
    </style>
</head>
<body>
    <div class="header">
        <h1>${subject}</h1>
    </div>
    
    <div class="content">
        <p>Dear ${name},</p>
        
        ${body}

        ${loginInfo}
        
        <p>Thank you for sending us your work.</p>
    </div>
    
    ${commonFooter}
</body>
</html>
`;
};
