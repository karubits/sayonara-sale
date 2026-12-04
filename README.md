# Sayonara Sale 🌸

Static moving-sale site, built by `build.mjs` and deployed to GitHub Pages
(`sayonara.karubits.com`) on every push to `main`.

## Add an item

Create a folder in `items/` (lowercase letters, numbers and dashes; it becomes the
item's address, e.g. `sayonara.karubits.com/desk-lamp`):

```
items/desk-lamp/
  item.md
  photos/        01.jpg, 02.jpg ...   first one (by filename) is the cover
  videos/        01.mp4 + 01.jpg      optional: web-ready clip and its poster image
  attachments/   receipt.pdf ...      optional
```

`item.md`:

```yaml
---
title: Desk lamp
price: 15              # selling for: euros, or: free. Leave out for "Make an offer"
new_price: 40          # optional: what it cost new
purchased: 2025-10     # optional: 2025-10, 2025-10-04, 2025, or any text
link: https://...      # optional: manufacturer's product page
available: now         # or a pickup window:
# available:
#   from: 2027-02-22
#   to: 2027-02-28
status: available      # available | reserved | sold | hidden
category: Home
photos: [side.jpg]      # optional: files to show first; the rest follow by filename
attachments:           # optional: nicer names for files in attachments/
  receipt.pdf: Original receipt
---
Description in **markdown**.
```

`status` is the switch for each ad:

- `available`: normal listing
- `reserved`: stays on the site with a diagonal RESERVED banner, for when a buyer
  has claimed it but collects later
- `sold`: diagonal SOLD banner, greyed out, moved to the end, email button removed
- `hidden`: unlisted. It does not appear on the main page, but anyone you give
  the address to can see it at `sayonara.karubits.com/<folder-name>`. Its photos
  and files **are** published. For a draft nobody should see, start the folder
  name with `_` instead (and remember the repository itself is public).

To unlist an item that is reserved or sold and keep its banner, leave `status`
as it is and add `unlisted: true`.

`available` also accepts any free text, e.g. `available: After Feb 10, evenings only`.

Folders starting with `_` are skipped, which is handy for drafts.

## Tell visitors what changed

The page shows a "Last updated" date (the day of the latest build) and a
"What's new" list taken from `changelog.md`. When you add or change something
worth mentioning, add a line under today's date at the top of that file:

```markdown
## 2026-12-10

- Added a [desk lamp](#desk-lamp).
- The standing desk is now reserved.
```

A link to `#folder-name` opens that item.

## Before you publish

- Photos are re-encoded, which removes location data from phone pictures.
- **Videos are published exactly as they are.** Convert them first so they play
  everywhere and carry no location data or sound:
  `ffmpeg -i in.mp4 -an -map_metadata -1 -vf scale=1920:-2,format=yuv420p -c:v libx264 -crf 23 -movflags +faststart 01.mp4`
  (phone HDR clips also need tone-mapping). Each video needs a poster image
  with the same name next to it (`01.jpg`); videos show after the photos.
- **Attachments are published exactly as they are.** Redact your name, address
  and payment details from receipts first.
- Keep unredacted originals in `items/<name>/private/`. That folder is never
  published and is ignored by git.

## Preview locally

```
npm install
npm run dev      # builds, then serves http://localhost:8080
```

## Settings

`site.config.json` holds the intro text, contact email, leaving date and the
approximate pickup circle. Keep the coordinates rough: the repository is public.
