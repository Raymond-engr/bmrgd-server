// The shared look of every BMRGD email. Teal header, white body, square corners, one plain footer.
const TEAL = '#164A58';
const INK = '#14242A';
const SOFT = '#4A5F67';
const RULE = '#C6D1D4';
const TINT = '#E8EFF0';
const CREAM = '#DEDEC8';

export const commonStyles = `
body {
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 17px;
    line-height: 1.55;
    color: ${INK};
    max-width: 640px;
    margin: 0 auto;
    padding: 24px 14px;
    background-color: ${TINT};
}
.header {
    background: ${TEAL};
    color: ${CREAM};
    padding: 22px 28px;
    text-align: left;
}
.header h1 {
    font-family: Arial, Helvetica, sans-serif;
    font-size: 23px;
    line-height: 1.2;
    margin: 0;
}
.content {
    padding: 28px;
    background-color: #ffffff;
    border: 1px solid ${RULE};
    border-top: 0;
}
.content p {
    margin: 0 0 16px;
}
.proposal-title {
    font-size: 19px;
    font-weight: bold;
    line-height: 1.35;
    padding: 14px 0;
    border-top: 1px solid ${INK};
    border-bottom: 1px solid ${RULE};
    margin: 18px 0;
}
.button {
    display: inline-block;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 16px;
    font-weight: bold;
    padding: 14px 24px;
    background-color: ${TEAL};
    color: #ffffff !important;
    text-decoration: none;
    margin: 8px 0 20px;
}
.credentials {
    background-color: ${TINT};
    padding: 16px 20px 2px;
    margin: 18px 0;
}
.highlight {
    font-weight: bold;
}
.footer {
    font-family: Arial, Helvetica, sans-serif;
    font-size: 14px;
    line-height: 1.6;
    color: ${SOFT};
    padding: 18px 28px;
}
.footer a {
    color: ${TEAL};
}`;

export const commonFooter = `
<div class="footer">
    <p>BMRGD-Biomedical Journal<br>
    Published by the Biomedical Research Group for Development<br>
    <a href="mailto:bmrgdbiomedicaljournal@uniben.edu">bmrgdbiomedicaljournal@uniben.edu</a></p>
</div>`;

/** @deprecated Use commonStyles instead */
export const submissionConfirmationStyles = commonStyles;

/** @deprecated Use commonFooter instead */
export const submissionConfirmationFooter = commonFooter;

/** @deprecated Use commonStyles instead */
export const statusUpdateStyles = commonStyles;
