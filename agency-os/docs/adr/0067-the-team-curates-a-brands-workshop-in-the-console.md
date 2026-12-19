# 0067. The team curates a brand's workshop in the console

- **Status:** Accepted
- **Date:** 2026-12-20
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ADR [0057](0057-the-screening-room.md), [0062](0062-a-production-queue-claude-works.md),
  [0063](0063-an-order-carries-the-whole-craft.md)

## Context

A brand's workshop (ADR 0063) holds the material every order starts from: finished pictures in
`pictures/` (described in `pictures/library.json`, each with its cut-out), raw stills and clips in
`raw/`, licensed songs in `music/`, and the founder's approved templates in `templates/`. Until now
only Claude changed it, over the API, so the founder had to ask Claude for every picture added or
taken out and every template dropped.

The founder asked, in Thai, for a page to manage raw material, pictures and videos (add or delete),
and a page to manage templates, which to keep and which not.

## Decision

1. **The API gains three workshop calls**, with the permissions the existing ones use:
   - `GET .../content/workshop/file/bytes?path=&sha256=` serves a picture, clip or song (jpg, png,
     mp4, mov, mp3, m4a; every file is at most 50 MB) as a stream with one `Range`, `ETag` and 304.
     Asked with its SHA-256 the browser may keep it a day; a different file at the place is 409.
     `content.draft.read`, with the media files' own rate budget.
   - `DELETE .../content/workshop/file?path=&sha256=` takes a file out for good, its bytes after the
     commit. It removes only the file named, and only when it is still the one the person saw
     (409 `workshop_file_changed`). `content.write`, audited as `content.workshop_file_removed`.
   - `POST .../content/workshop/file/move` `{from, to, sha256}` puts a file in another place without
     its bytes being sent again: the row keeps its id, so the stored bytes stay where they are. Both
     places pass the path rules, the type stays (`type_changed`), the target must be free
     (`workshop_file_exists`). `content.write`, audited as `content.workshop_file_moved`.
     Removal and move take the same library lock as a save, inside the tenant's RLS scope.
2. **Switching a template off is a move**, from `templates/` to `templates-off/`, a normal folder
   of the workshop. The engine (`engine/template.mjs`, `engine/make.mjs`) reads only `templates/`,
   and `guide/START.md` tells workers never to use `templates-off/`. A template is never deleted
   from the console; switching it back is the same move the other way.
3. **The library page** (`คลังรูปและวิดีโอ`, linked beside the calendar on the content page) has
   three parts: finished pictures grouped as the shop's and found ones (the found ones with their
   photographer, licence and source page), each with its cut-out; raw stills and playable clips; and
   playable songs. Pictures load lazily in fixed frames.
   - **Adding** puts pictures and clips in `raw/` and songs in `music/`. The browser computes the
     SHA-256 and sends the file to the console, which streams it to the API's signed upload; the API
     checks the bytes. A name is cleaned to the path rules, and a name already taken is refused
     before anything is sent. The person says where it came from (the shop, or a free library, with
     the page and licence required), which is saved in `<folder>/notes.json`. The page says that new
     material goes to raw first and Claude finishes it before it is used.
   - **Deleting** asks first: what goes (a picture with its cut-out), that it cannot be undone, and
     which made pieces and templates name it. Deleting a picture also takes its entry out of
     `library.json`. Notes and the library are changed by read, change, save over what was read,
     and once more when a worker saved in between.
4. **The template page** (`แม่แบบ`) shows each template's name, use, group, format and approval,
   in use or switched off, with one button: `ไม่เอาแบบนี้` or `เอากลับมาใช้`.

## Alternatives considered

### Claude-only curation

- **Pros:** no new pages; every change goes through someone who knows the workshop.
- **Cons:** the founder waits for a chat for every picture, and cannot see what the brand holds.

### A bin for deleted files

- **Pros:** a mistaken deletion can be undone.
- **Cons:** a second state for every file, a quota that counts files nobody sees, and a cleanup job.
  Deletion asks first and shows where the file is used; templates, the costly part, are only ever
  switched off.

### The browser sends the bytes straight to the API

- **Pros:** the console's server carries no bytes.
- **Cons:** it needs CORS on the API and the API's origin in the console's `connect-src`. The
  console already streams media uploads through its own route (ADR 0053), and the browser never
  talks to the API.

## Consequences

- The team can add, delete and switch without Claude; workers find what the team left.
- A made piece whose picture was deleted cannot be made again from its plan. The page says how many
  pieces use a picture before it goes.
- Looking for uses reads every piece and template of the brand, six at a time. That is fine for
  dozens of pieces; a brand with thousands would need a search in the API.
- The end-to-end tests do not start the workshop storage, so these pages are covered by component,
  handler and route tests.
