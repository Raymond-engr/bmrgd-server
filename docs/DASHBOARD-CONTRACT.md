# What the dashboards must know

28 December 2026, backend at commit `a992263`. This lists what differs from UBJH. All paths are under `/api/v1`, and
every route is in `swagger.yaml`.

## Not finished
- ISSN, DOI prefix, domains and payment account details are still empty in `.env`.
- DOI registration and Internet Archive upload have not been run with real credentials, and no real email has been sent.
- Nothing is deployed.
- After the blind copy is uploaded, `originPdfFile` is an admin-only URL, so an author cannot download their original.
- Author responses include `overrideHistory`, with the admin's reason, as in UBJH.
- `POST /revise-manuscript/:id/revise` has no sign-in and fails with a 500. Use `submit-revision`.

## All dashboards

### Signing in
The three login routes are unchanged. `user.roles` is new, in the login and `verify-token` responses:
```json
{ "success": true, "accessToken": "...",
  "user": { "id": "...", "name": "...", "email": "...", "role": "reviewer", "roles": ["author", "reviewer"] } }
```
`role` is the one signed in as, and a token works only for it. To switch, sign in on the other login page. A wrong
email, password or role all answer 401 "That email and password do not match."

A password reset (`POST /auth/forgot-password`, then `/auth/reset-password`) ends every session: expect 401
"Please sign in again". Admin accounts are not reset this way.

A rate limit answers 429, never 401.

### Paper data
- `manuscriptNumber` is `BMRGD-2026-0001`. Revisions add `-R1`, `-R2`. Show it wherever a paper is listed.
- `articleType` also accepts `short_communication` and `case_report`.
- Revision and edit uploads accept `.doc` and `.docx`. A wrong type answers 400.

## Admin dashboard

### Manuscripts
`GET /admin/manuscripts`, search and detail add these fields. Search also matches the number.
```json
{ "manuscriptNumber": "BMRGD-2026-0001", "articleType": "research_article",
  "submitter": { "name": "...", "email": "...", "phoneNumber": "..." },
  "copyrightForm": "https://api.example.org/api/v1/admin/manuscripts/<id>/copyright-form",
  "originPdfFile": "https://api.example.org/api/v1/admin/manuscripts/<id>/original",
  "payment": { "status": "not_due", "history": [] },
  "assignedReviewerCount": 3, "isReviewProcessCompleted": true }
```
A submission fills `phoneNumber` only if the account had none.

### Downloads (new)
`GET /admin/manuscripts/:id/copyright-form`, `/original` and `/original?version=revised` return the file as an
attachment, 404 if there is none. They need the `Authorization` header, so **a plain link gets 401**: fetch as a blob.

### Blind copy
`PUT /admin/manuscripts/:id/edit` (field `file`) keeps the author's first upload privately and replaces the public
file. Later edits replace only the copy. `originPdfFile` or `originRevisedPdfFile` being set means a copy exists.

### Assigning reviewers
`POST /admin/assign-review/:manuscriptId`
```json
{ "assignmentType": "manual", "reviewerIds": ["..."], "confirmNoNames": false }
```
`reviewerId` still works. Three places per paper. Automatic assignment fills the empty ones, and `message` says if some
stay empty.
```json
{ "success": true, "message": "Manuscript assigned to reviewer successfully",
  "data": { "reviewer": { "id": "...", "name": "...", "email": "..." },
            "reviewers": [{ "id": "...", "name": "...", "email": "..." }], "dueDate": "2027-01-18T00:00:00.000Z" } }
```
Without a copy, a reviewer who is not an admin is refused with 400 unless `confirmNoNames` is `true`. The same applies
to `PUT /admin/reassign-review/:reviewId`. Ask the admin to confirm, and never send `true` by default.

`GET /admin/assign-review/:id/eligible-reviewers`, `/admin/reassign-review/eligible-reviewers/:id` and, for papers not
revised in place, `eligible-reviewers-revised/:id` list every active reviewer and admin except the author and those
assigned. Show the three flags as notes. None of them blocks.
```json
{ "success": true, "data": [{ "_id": "...", "name": "...", "email": "...", "role": "reviewer",
  "sameField": true, "sameDepartment": false, "coAuthor": false }] }
```

### Late reviews
The worker (`npm run worker`) emails a reviewer on the due date and 1 and 2 weeks after it, once each, while the paper
is under review. A review 3 weeks late is marked `overdue`. `GET /admin/assign-review/check-overdue` does the same on demand:
```json
{ "success": true, "message": "Review deadline check completed", "data": { "remindersSent": 2, "overdue": 5 } }
```
`overdue` counts unfinished reviews past their due date on papers under review.

A review marked `overdue` can still be saved and submitted. It counts in `overdue` on both statistics routes and in
`pendingReviews` on the manuscript review detail.

### Tally and decisions
A first submission is ready when three reviews are in. A revision needs however many were assigned. `not_publishable`
is against, the other decisions are in favour. `tally` is on `GET /admin/decisions` items and on
`GET /admin/manuscript-reviews` items and detail.
```json
"tally": { "inFavour": 2, "against": 1, "required": 3, "recommendation": "publishable" }
```
`recommendation` is `publishable`, `not_publishable`, or `null` while reviews are missing or evenly split. Nothing
starts a reconciliation review now. `hasDiscrepancy` and `withDiscrepancy` mean an even split.

### Sending reviews
`POST /admin/manuscript-reviews/:id/send-review` is how the editor asks for a revision.
```json
{ "allowRevision": true, "revisionType": "minor", "commentsForAuthor": "...", "reviewerIds": ["..."] }
```
`commentsForAuthor` is what the author gets: **let the editor edit it, even with one review**. Send it each time. It is
required with more than one review, as is `reviewerIds`. `revisionType` is `minor` or `major`. The paper stays
`review_communicated`; show `revisionType` to the author.

### Revisions
The author can upload one while the paper is `minor_revision` or `major_revision`, or `review_communicated` with
revision allowed. A decision or override chooses no reviewers, so unless the reviews were sent first, the editor
assigns them once the copy is up.

An author's revision goes straight to admin reviewers only. It shows as `under_review` with no other reviewer until the
admin uploads a copy with `PUT /admin/manuscripts/:id/edit`, which assigns the reviewers chosen when the review was
sent. **Show these as waiting for a copy.**

### Override
`POST /admin/override-decision/:manuscriptId/override` answers 400 without a `reason`. It works at any status with any
number of reviews.

### Fee (new)
Approval, normal or override, makes `payment.status` `due`. **Add a control to change it.**
`PATCH /admin/manuscripts/:id/payment`
```json
{ "status": "waived", "note": "Invited paper" }
```
`status` is `not_due`, `due`, `paid` or `waived`. A note is required to waive.
```json
{ "success": true, "message": "Payment updated",
  "data": { "manuscriptId": "...", "payment": { "status": "paid", "updatedBy": "...", "updatedAt": "...",
    "history": [{ "status": "paid", "updatedBy": "...", "updatedAt": "..." }] } } }
```

### Publishing
`POST /publication/publications/:articleId/publish` is now `multipart/form-data`, not JSON.

| Field | Rule |
|---|---|
| `pdfFile` | New and required. The final PDF, up to 10 MB. It replaces the reviewers' Word file |
| `volumeId`, `issueId` | As before |
| `articleType` | Optional. Defaults to the type on the paper, so send no default of your own |
| `pages[start]`, `pages[end]` | Optional, as bracketed fields, not a JSON string |
| `publishDate`, `customDOI` | Optional |
| `doiEnabled`, `internetArchiveEnabled`, `emailNotificationEnabled` | `true` or `false` |

400 with a `message` when a submitted paper is not `paid` or `waived`, the PDF is missing or not a PDF, or a chosen
service is off. The refusal for a service that is off also applies to `POST /publication/publications/manual`, which
needs no payment. A custom DOI skips only DOI registration. Disable Publish until the fee is settled.

Publishing, a manual upload and replacing the PDF also set `pdfSize` and `firstPageImage` on the article, which takes
about a second. Nothing needs sending. A PDF that cannot be drawn is still published, without `firstPageImage`.

A manual upload prints co-authors in the order `coAuthorIds[]` arrives, and answers 400 if an author is listed twice. It
takes an optional `authorDetails`, JSON text of `[{ user, name, faculty, affiliation }]`, for what to print on this
paper; anything left out comes from the account. `authorId` is the author readers write to.

`GET /publication/services` (new) says which switches to enable:
```json
{ "success": true, "data": { "doi": false, "internetArchive": false, "notifications": true } }
```

Approval creates an unpublished article with no `volume` or `issue`, so pending lists must allow for that. Public
article responses no longer give `coAuthors[].email`.

### Accounts
`/reviewer/invite`, `/reviewer/add` and the author equivalents add the role to an existing account, and answer 400 only
if it already has it. Someone with a password gets a sign-in link and keeps it. `send-credentials` and
`resend-credentials` do the same, so "resend" no longer resets a password. Deleting a reviewer or author removes that
role, and the account only if it has no other.

Since 2026-12-28 a new submission needs an email, department and institution for every co-author, so none is added to
`incompleteCoAuthors`. Older records keep theirs: such a co-author appears on the published article only if completed
before approval. An approved article also carries `affiliations`, `authorMarks` and `correspondingAuthor`, built from
what was typed on the submission form. Article responses, including pending publications, give author names as typed
for that paper (`authorNames`); manuscript screens still show the account's name.

## Names hidden in Word files
Since 2026-12-29 a `.docx` downloaded from `/uploads/documents/` comes without the names Word hides in it: document
properties, the thumbnail, comment text and authors, tracked changes (accepted, so deleted text is gone) and paths on
the author's computer. The stored file is not changed. A `.docx` that cannot be read answers 400. Names typed in the
text, headers or pictures stay, so the copy without names is still needed.

`PUT /admin/manuscripts/:id/edit` and `edit-revised` now take `.docx` only. Assigning a non-admin reviewer to a paper
whose file is `.doc` answers 400, even with `confirmNoNames`.

## Reviewer dashboard

No response names the author. `GET /reviewsys/:id` gives the paper only these fields: `title`, `abstract`, `keywords`,
`pdfFile`, `revisedPdfFile`, `revisionType`, `revisedFrom`. In `GET /reviewer/dashboard`, each paper in
`assignedReviews` has only `title`, `status` and `createdAt`. `GET /reviewsys/assignments`:
```json
{ "success": true, "count": 1, "data": [{ "_id": "...", "status": "in_progress", "reviewType": "human",
  "dueDate": "2027-01-18T00:00:00.000Z",
  "manuscript": { "_id": "...", "title": "...", "status": "under_review", "createdAt": "..." } }] }
```
`revisedPdfFile` is left out until the admin has uploaded the revised copy. In `reconciliation-data`, the names are
`Reviewer 1` and `Reviewer 2`.

## Author dashboard

`GET /author/dashboard` and `/author/manuscripts/:manuscriptId` add `manuscriptNumber`, `articleType` and:
```json
"payment": { "status": "due", "updatedAt": "..." }
```
The note and history are not sent to authors.

`GET /co-author/manuscripts/:manuscriptId/co-authors` and `PUT /co-author/co-authors/:id` answer only the paper's
submitter. Anyone else gets 404. Completing a co-author adds them to the paper and to its revisions.

`POST /revise-manuscript/:id/submit-revision` returns the new paper. Its message no longer says it went to re-review.
```json
{ "success": true, "message": "Revision submitted successfully.",
  "data": { "manuscriptId": "...", "manuscriptNumber": "BMRGD-2026-0001-R1" } }
```
