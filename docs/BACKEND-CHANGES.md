# What must change from UBJH

The renaming script has already changed names, colours, the email look, publisher, licence and field list.
This file is about behaviour. Tick a box when it is built and tested. Paths are under `src/`.

## Phase 1: approval and publishing
- [x] **Approving a paper fails today.** `finalDecisions.controller.ts` and `overrideDecision.controller.ts` create an
  `Article` without `volume` and `issue`, which `article.model.ts` requires. Validation throws, so a normal approval never
  saves, and an override saves the status but returns 400 with no article. Require both only when `isPublished` is true.
- [x] Both files build that article in the same way. Move it into one shared function.
- [x] **Published papers offer the wrong file.** The article gets the reviewers' Word file as `pdfFile`, and
  `updateManualArticle` refuses papers that came from a submission. Accept a final PDF on
  `POST /publication/publications/:articleId/publish` (multipart, `pdfFile`), and refuse to publish without one.
- [x] Add `short_communication` and `case_report` to `ArticleType`. Copy the type from the manuscript on approval.
- [x] DOI, Internet Archive and new-paper emails stay per-paper choices, as in UBJH. Add
  `GET /publication/services` returning `{ doi, internetArchive, notifications }`, each true only when its credentials are in
  `.env`. Refuse a publish that asks for one that is off, with a clear message. Metadata for indexing always runs.
- [x] A custom DOI should skip only DOI registration. Today it skips every job, emails included.
- [x] Public article responses include every co-author's email. Return an email for the main author only.

## Phase 2: submission
- [x] Follow "Submit a paper" in API-CONTRACT.md: copyright form, paper type, phone, optional ORCID, .doc files, limits.
- [x] `manuscriptNumber`: `BMRGD-YYYY-NNNN`, counted per year with an atomic counter. A revision keeps its number and adds
  `-R1`, `-R2`. Put it in the response, every email to the author, admin search and the dashboards' data.
- [x] Stored file names contain the uploaded name, which can name the author. Name files by number or random id.
- [x] Everything in `/uploads` is public. Keep copyright forms and originals in a private folder, and serve them through
  signed-in admin routes such as `GET /admin/manuscripts/:id/copyright-form` and `/original`.
- [x] The confirmation must not promise sign-in details "within 24 hours". The editors send them when they choose.

## Phase 3: accounts
- [x] One account, several roles. Add `roles: UserRole[]`, filled from `role` for existing users. `role` in the token is the
  one signed in as. Many controllers check `req.user.role`, so set `req.user` to a plain object with that role. Never assign
  it on the database document, because a later `save()` would store it.
- [x] Change queries that filter on `role` to `roles`. Inviting or adding someone who already has an account adds the role.
  Removing a reviewer removes the role, not an account that is also an author.
- [x] Sending author details generates a new password. For an account that already has one, email a sign-in link instead,
  or a reviewer who submits a paper loses their password. This happens in `author-management.controller.ts`,
  `author.controller.ts`, `reviewer.controller.ts` and `sendReview.controller.ts`.
- [x] Password reset, as in API-CONTRACT.md. Store only a hash of the token. Use `templates/emails/passwordReset.template.ts`.
- [x] Ending every session: add a number to the user, put it in both tokens, raise it on reset, and check it on access and
  refresh. The blacklist only covers tokens already seen.
- [x] Sign-in says whether an email exists. Use one message: "That email and password do not match."
- [x] `passwordGenerator.ts` uses `Math.random`. Use `crypto`.

## Phase 4: review
- [x] Three reviewers. Put the number in one constant. Two is assumed in `assignReview`, `review`, `adminReview`,
  `finalDecisions`, `manuscriptReviews`, `reconciliation`, `sendReview`, `admin.controller.ts` (search for `humanReviews`)
  and `review.model.ts`.
- [x] A paper is ready for a decision when every assigned review is in: three for a first submission, or however many were
  assigned to a revision. Return a tally `{ inFavour, against, required, recommendation }`. `not_publishable` is against,
  the other three are in favour. More than half carries it.
- [x] Three votes can't tie, so nothing starts a reconciliation review any more. Leave its code and fields, because the
  dashboards read them.
- [x] Assign several at once: `reviewerIds: string[]` next to today's `reviewerId`. Automatic assignment fills empty places.
- [x] Automatic matching: active reviewers, same field first, then others, then the lightest workload. Leave out the
  author, co-authors, and anyone in the author's department at the same institution. Replace `getEligibleFaculties` everywhere.
- [x] Manual assignment lists every active reviewer and admin, with `{ sameField, sameDepartment, coAuthor }` as notes.
  Refuse only the author and someone already assigned.
- [x] Blind copy: `PUT /admin/manuscripts/:id/edit` already swaps the file. Record that it was done, and keep the first
  original, since a second edit overwrites it today. Assigning a reviewer who isn't an admin needs the copy, or
  `confirmNoNames: true`.
- [x] Reviewer responses must not include `submitter`, `coAuthors`, `originPdfFile`, `originalFilename` or other reviewers'
  names. `getReconciliationData` sends the whole manuscript and names. Drop the author's name from review assignment emails.
- [x] Override stays, and works at any status with any number of reviews. Reason required. It also skips the blind copy rule.

## Phase 5: fee and contact
- [x] `payment` on the manuscript: `status` (`not_due`, `due`, `paid`, `waived`), `note`, `updatedBy`, `updatedAt`. It becomes
  `due` on approval, normal or override. `PATCH /admin/manuscripts/:id/payment` changes it, and waiving needs a note.
- [x] Publishing needs `paid` or `waived`. Manual uploads of past papers don't.
- [x] The acceptance email shows both fees, asks for the manuscript number as reference and a reply with the receipt, and
  prints `PAYMENT_DETAILS_NGN` and `PAYMENT_DETAILS_USD` from `.env`. If they are empty it says the editors will send them.
- [x] `POST /contact`, as in API-CONTRACT.md. Send to `SUPPORT_EMAIL` with reply-to set to the sender. Escape what they typed.
  Limit it to about five an hour per address. Nothing is stored.

## Phase 6: finish
- [x] Emails: a real subject for each, plain wording, the manuscript number, no promises about indexing or DOI. Escape names,
  titles and comments before they go into HTML.
- [x] `.env.example` lists every variable the code reads, and `validateEnv.ts` treats the optional services as optional.
- [x] `swagger.yaml` and `README.md` match the new routes.
- [x] A test of the whole path with an in-memory MongoDB and no real email: submit, blind copy, assign three, two in favour,
  approve, mark paid, publish with a PDF, read it publicly. Then the same paper path with an override and no reviews, password
  reset ending old sessions, and one account signing in as author and reviewer.
- [x] `docs/DASHBOARD-CONTRACT.md`: for each dashboard, every route, field or rule that differs from UBJH, with an example
  response. Start it with the date, the commit and what isn't finished.

## Where things stand (28 December 2026)
All six phases are built and committed. What is left is listed at the top of DASHBOARD-CONTRACT.md. The START steps in the kit prompt are done:
don't run `rebrand-server.mjs` again.

- New-paper emails count as on whenever SMTP is set up. Raymond chose not to add a separate switch.
- Change only the BMRGD folders. Don't touch any UBJH repository.
- Lint is at 139 errors (it started at 168). Add none.
- Tests run one file at a time, because they share the upload folders.
- The rules for reviews are in `Review_System/services/`: tally, matching, blind copy check and assigning.
- `originPdfFile` (or `originRevisedPdfFile`) being set is the record that a copy without names was uploaded.
- `ADMIN_EMAIL` may be any valid address.
- `firstPageImage` and `pdfSize` are made from the final PDF (`Articles/services/pdfAssets.ts`, pdfjs-dist, chosen by
  Raymond). Articles from before this need `npm run backfill:pdf`. The server needs Node 22.13 or newer.
- CORS on `/uploads` is checked in `tests/wholePath.test.ts`.
