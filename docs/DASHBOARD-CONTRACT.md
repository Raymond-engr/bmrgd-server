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
