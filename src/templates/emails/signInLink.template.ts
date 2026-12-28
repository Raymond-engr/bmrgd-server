import { commonStyles, commonFooter } from './styles';

export const signInLinkTemplate = (
  name: string,
  role: string,
  loginUrl: string,
  forgotUrl: string
): string => `
<html>
<head>
    <style type="text/css">
        ${commonStyles}
    </style>
</head>
<body>
    <div class="header">
        <h1>Sign in to the journal</h1>
    </div>

    <div class="content">
        <p>Dear ${name},</p>
        <p>You can sign in as ${role === 'author' ? 'an author' : `a ${role}`} with the password you already have.</p>
        <a href="${loginUrl}" class="button">Sign in</a>
        <p>If you do not remember it, <a href="${forgotUrl}">choose a new one</a>.</p>
    </div>

    ${commonFooter}
</body>
</html>
`;
