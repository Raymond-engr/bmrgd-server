# What the dashboards must know

Differences from UBJH that the admin, author or reviewer dashboards would notice. Updated phase by phase.

## Publishing (phase 1)

### `POST /publication/publications/:articleId/publish`
Now `multipart/form-data`, not JSON.

| Field | Rule |
|---|---|
| `pdfFile` | NEW and required. The final PDF, up to 10 MB. It replaces the reviewers' Word file |
| `volumeId`, `issueId` | As before |
| `articleType` | Optional. Defaults to the type on the paper, so don't send a default of your own |
| `pages[start]`, `pages[end]` | Optional. Send as bracketed fields, not as a JSON string |
| `publishDate`, `customDOI` | Optional, as before |
| `doiEnabled`, `internetArchiveEnabled`, `emailNotificationEnabled` | `true` or `false` |

400 with a `message` when the PDF is missing, the file is not a PDF, or a chosen service is off.
The same 400 for a service that is off applies to `POST /publication/publications/manual`.

A custom DOI now skips only DOI registration. Internet Archive and emails follow their switches.

### `GET /publication/services` (new, admin)
```json
{ "success": true, "data": { "doi": false, "internetArchive": false, "notifications": true } }
```
Disable the switch for anything that is `false`.

### Paper types
`articleType` also accepts `short_communication` and `case_report`. Manuscripts now have an optional `articleType`,
filled once submission sends it (phase 2).

### Public article responses
`coAuthors[]` no longer has `email`. `author.email` is unchanged.

### Approval
Approving, normally or by override, now creates an unpublished article with no `volume` or `issue`. Both are set at
publishing, so anything listing pending papers must allow for them being absent.

## Submission (phase 2)

### Manuscript data
Admin list, search and detail now carry:

| Field | Note |
|---|---|
| `manuscriptNumber` | `BMRGD-2026-0001`. Revisions add `-R1`, `-R2`. Search matches it |
| `articleType` | As on articles |
| `submitter.phoneNumber` | Only filled from a submission if the account had none |
| `copyrightForm` | A signed-in admin URL, not a public file |
| `originPdfFile`, `originRevisedPdfFile` | Once an edited copy is uploaded, a signed-in admin URL |

### Signed-in downloads (new, admin)
`GET /admin/manuscripts/:id/copyright-form`, `GET /admin/manuscripts/:id/original` and
`GET /admin/manuscripts/:id/original?version=revised` return the file as an attachment. 404 if there is none.
They need the `Authorization` header, so **a plain link gets 401**: fetch them as a blob.

### Edited copies
`PUT /admin/manuscripts/:id/edit` moves the author's first upload off the web and keeps it. Later edits replace the
copy and leave that original alone.

### Uploads
Revision and admin edit uploads accept `.doc` as well as `.docx`. A wrong type answers 400.

### Co-authors
A co-author with a name and an email is added to the paper. One without an email is kept in `incompleteCoAuthors`
and **does not appear on the published article** until completed before approval.

## Accounts (phase 3)

### Signing in
The three login routes are unchanged. `user.roles` is new, in the login and `verify-token` responses:
```json
{ "id": "...", "name": "...", "email": "...", "role": "reviewer", "roles": ["author", "reviewer"] }
```
`role` is the one signed in as, and a token works only for it. To switch, sign in on the other login page.
A wrong email, password or role all answer 401 "That email and password do not match."

### Adding people who already have an account
`/reviewer/invite`, `/reviewer/add` and the author equivalents now add the role. They answer 400 only if the account
already has that role. Someone with a password gets a sign-in link and keeps the password.
`send-credentials` and `resend-credentials` behave the same way, so "resend" no longer resets a password.

### Deleting
Deleting a reviewer or author removes that role. The account goes only if it has no other role.

### Password reset (public site, already built)
`POST /auth/forgot-password`, `GET /auth/reset-password/:token`, `POST /auth/reset-password`, as in API-CONTRACT.md.
A reset ends every session: expect 401 "Please sign in again". Admin accounts are not reset this way.

## Review (phase 4)

### Three reviewers, and the tally
A first submission takes three reviewers and is ready for a decision when all three reviews are in. A revision needs
however many were assigned to it. `not_publishable` is against, the other decisions are in favour.

```json
"tally": { "inFavour": 2, "against": 1, "required": 3, "recommendation": "publishable" }
```
`recommendation` is `publishable`, `not_publishable`, or `null` while reviews are missing or evenly split.
`tally` is on `GET /admin/decisions` items, and on `GET /admin/manuscript-reviews` items and detail.

Nothing starts a reconciliation review now. `hasDiscrepancy` and `withDiscrepancy` mean an even split.

### `POST /admin/assign-review/:manuscriptId`
```json
{ "assignmentType": "manual", "reviewerIds": ["..."], "confirmNoNames": false }
```
`reviewerId` still works. Automatic assignment fills all the empty places, and its `message` says if some stay empty.
The response adds `data.reviewers[]`; `data.reviewer` is the first of them.

### Copy without names
A reviewer who is not an admin can only be given a paper after `PUT /admin/manuscripts/:id/edit` (or `edit-revised`)
has uploaded a copy, or with `confirmNoNames: true`. Otherwise 400. This applies to `PUT /admin/reassign-review/:reviewId`
too. `originPdfFile` or `originRevisedPdfFile` being set means the copy exists. Ask for confirmation in the dashboard,
and don't send `true` by default.

### Eligible reviewers
`/admin/assign-review/:id/eligible-reviewers`, `/admin/reassign-review/eligible-reviewers/:id` and, for papers not revised
in place, `eligible-reviewers-revised/:id` now list every active reviewer and admin except the author and those already
assigned. Each has `sameField`, `sameDepartment` and `coAuthor` to show as notes. None of them blocks.

### Revisions
An author's revision no longer goes straight to reviewers, except admins. It shows as `under_review` with no reviewer
until the admin uploads a copy with `PUT /admin/manuscripts/:id/edit`. That upload assigns the reviewers chosen when the
review was sent. **The dashboard should show these as waiting for a copy.**

### Reviewer dashboard
`revisedPdfFile` is left out until the admin has uploaded the revised copy. In `reconciliation-data`, names are
`Reviewer 1` and `Reviewer 2`, and `manuscript` carries only the fields a normal review shows.

### Override
`POST /admin/override-decision/:manuscriptId/override` now answers 400 without a `reason`.

## Fee (phase 5)

### Payment on a manuscript
```json
"payment": { "status": "due", "note": "...", "updatedBy": "<userId>", "updatedAt": "...", "history": [] }
```
`status` is `not_due`, `due`, `paid` or `waived`. Approval, normal or override, makes it `due`. It is on the admin list
and detail. Author responses carry only `status` and `updatedAt`.

### `PATCH /admin/manuscripts/:id/payment` (new, admin)
```json
{ "status": "waived", "note": "Board member" }
```
A note is required to waive. Returns `data: { manuscriptId, payment }`. Every change is kept in `history`.

### Publishing
`publish` answers 400 until a submitted paper is `paid` or `waived`. Manual uploads of past papers need nothing.
**The dashboard needs a control to mark payment**, and should disable Publish until then.
