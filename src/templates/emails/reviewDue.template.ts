import { commonStyles, commonFooter } from './styles';

export const reviewDueTemplate = (
  reviewerName: string,
  manuscriptTitle: string,
  reviewUrl: string,
  dueDate: Date
): string => {
  const date = dueDate.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const is = dueDate.getTime() > Date.now() ? 'is' : 'was';

  return `
<html>
<head>
    <style type="text/css">
        ${commonStyles}
    </style>
</head>
<body>
    <div class="header">
        <h1>Your Review Is Due</h1>
    </div>

    <div class="content">
        <p>Dear <strong>${reviewerName}</strong>,</p>

        <p>This is a reminder that your review of the following manuscript ${is} due on <strong>${date}</strong>:</p>

        <div class="proposal-title">"${manuscriptTitle}"</div>

        <a href="${reviewUrl}" class="button">Complete Review Now</a>

        <p>If you need more time, please tell the editorial office.</p>
    </div>

    ${commonFooter}
</body>
</html>
`;
};
