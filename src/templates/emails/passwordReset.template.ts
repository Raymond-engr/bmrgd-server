import { commonStyles, commonFooter } from './styles';

export const passwordResetTemplate = (resetUrl: string): string => `
<html>
<head>
    <style type="text/css">
        ${commonStyles}
    </style>
</head>
<body>
    <div class="header">
        <h1>Choose a new password</h1>
    </div>

    <div class="content">
        <p>Someone asked for a new password for the account that uses this email address. If it was you, choose one within the next hour.</p>
        <a href="${resetUrl}" class="button">Choose a new password</a>
        <p>If it was not you, you can ignore this email. Your password stays as it is.</p>
        <p>The button works once.</p>
    </div>

    ${commonFooter}
</body>
</html>
`;
