import { commonStyles, commonFooter } from './styles';

export const overdueReviewTemplate = (
  reviewerName: string,
  manuscriptTitle: string,
  reviewUrl: string,
  reminderType: '1_WEEK' | '2_WEEKS'
): string => {
  let reminderMessage = 'Your review is 1 week overdue.';
  if (reminderType === '2_WEEKS') {
    reminderMessage =
      'Your review is 2 weeks overdue. Further action may be taken if it is not submitted soon.';
  }

  return `
<html>
<head>
    <style type="text/css">
        ${commonStyles}
        .overdue-notice {
            color: #9E1B20;
            font-weight: bold;
            padding: 10px;
            background-color: #F7E9EA;
            border-left: 3px solid #9E1B20;
            margin: 15px 0;
        }
    </style>
</head>
<body>
    <div class="header">
        <h1>OVERDUE: Manuscript Review</h1>
    </div>
    
    <div class="content">
        <p>Dear <strong>${reviewerName}</strong>,</p>
        
        <p>Our records indicate that your review for the following manuscript is now <strong>overdue</strong>:</p>
        
        <div class="proposal-title">"${manuscriptTitle}"</div>
        
        <p class="overdue-notice">${reminderMessage}</p>
        
        <p>Your expert evaluation is critical to our journal's quality, and the decision on this manuscript cannot be finalized without your input.</p>
        
        <a href="${reviewUrl}" class="button">Complete Review Now</a>
        
        <p>If you are experiencing difficulties completing the review or need an extension, please inform the editorial office immediately.</p>
    </div>
    
    ${commonFooter}
</body>
</html>
`;
};
