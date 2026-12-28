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
