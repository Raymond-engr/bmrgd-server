# Endpoints BMRGD needs that UBJH does not have

Base path `/api/v1`, same as UBJH. Every response keeps UBJH's shape: `{ success, message?, data? }`.
Everything not listed here works as it does in UBJH, with the same paths and field names.

## Submit a paper (changed)
`POST /submit/manuscript`, `multipart/form-data`, no sign-in
| Field | Type | Rule |
|---|---|---|
| `manuscriptFile` | file | .doc or .docx, up to 10 MB |
| `copyrightForm` | file | NEW. .doc, .docx, .pdf, .jpg or .png, up to 10 MB |
| `articleType` | text | NEW. `research_article`, `review_article`, `short_communication` or `case_report` |
| `title` | text | 10 characters or more |
| `abstract` | text | 100 characters or more, 250 words at most |
| `keywords` | JSON array | Three to six |
| `submitter` | JSON | `name`, `email`, `phoneNumber` (NEW), `faculty`, `affiliation`, and `orcid` (now optional) |
| `coAuthors` | JSON array | `name`, `email`, `faculty`, `affiliation` (all required since 2026-12-28), and optional `orcid` |

The form's "Department" field is sent as `faculty`, and "Institution" as `affiliation`, for the submitter and for each
co-author. A published paper's `affiliations`, `authorMarks` and `correspondingAuthor` come from these. Each author
needs a different email, ignoring capitals, or the answer is 400.

Public article responses give each author's name as typed for that paper, which can differ from the account's.
Returns 201 with `data: { manuscriptId, manuscriptNumber }`. Show `manuscriptNumber`, such as `BMRGD-2026-0001`.

## Contact
`POST /contact`, JSON, no sign-in
| Field | Rule |
|---|---|
| `topic` | `my_paper`, `correction`, `review` or `collaboration` |
| `name`, `email`, `message` | Always needed. Message up to 5,000 characters |
| `manuscriptNumber` | Needed for `my_paper` |
| `paperTitle` | Needed for `correction` |
| `field`, `institution` | Both for `review`. Only `institution` for `collaboration` |
| `website` | A hidden field for catching bots. People never see it, so it stays empty |

Returns 200. A 429 means too many messages.

## Password reset, for authors and reviewers
1. `POST /auth/forgot-password` with `{ email }`. Always 200 with the same message, whether or not the account exists.
2. `GET /auth/reset-password/:token`. 200 if the link still works, 410 if it is used, expired or wrong. The page calls
   this on load to choose between the form and the expired page.
3. `POST /auth/reset-password` with `{ token, password }`. Eight characters or more. 200, or 410 as above. It ends every
   other session of that account.

The email links to `{FRONTEND_URL}/reset-password/{token}`. The link works once, for one hour.

## PDF size and first page
Published articles carry `pdfSize`, a label such as `432 KB`, and `firstPageImage`, the address of a JPEG of page 1
under `/uploads/article_pages/`. Both are absent if not yet made, and the picture alone if the PDF could not be drawn.
Search results carry neither.

## Paper types on published articles
`articleType` also accepts `short_communication` and `case_report`. Show `research_article` as "Original article".
