# Workshop job desk

A static, single-page car workshop manager. Everything (HTML, CSS, JavaScript) is in `index.html`. There is no backend, build step or framework. Open the file in a browser to run it.

## Requirements from the team lead
- One scrollable static page with 4 to 5 fully working tabs.
- About 7 to 8 working fields in every tab.
- One tab is a form with a data table under it. Submitted entries go into the table.
- After a refresh the table keeps its rows and numbering continues (4 rows saved, then refresh, next entry is number 5).

These come before every improvement. If an improvement would break one, it is not added.

## Tabs
Job entry (form and table), Inspection, Cost estimate, Service due, Settings, in the order of the work. Cost estimate has 7 fields; the others have 8. The "Working on" bar is not a field of any tab.

## Workflow
Job entry → Inspection → Cost estimate → Service due → Delivered. Job entry is the main module; the other three belong to a job.
- `S.sel` is the selected job (empty = no job). It is saved, so it stays after a refresh.
- `S.linked[jobId]` holds each job's own data: `est` (estimate), `svc` (service details), `chk` (inspection marks), `billed` (total saved to the job, or `null`) and `next` (saved next service date, or `''`). `newLink(job)` makes it: an empty estimate (no prices are guessed) and a service starting from the job's Ready by date.
- `box(g)` gives what the Inspection, Cost estimate and Service due boxes show: the selected job's own data, or `S.est`, `S.svc` and `S.chk` (the simple calculators) when no job is selected.
- The Working on bar (`#workbar`) shows on those three tabs only: job number, customer, car, plate, a "Change job" dropdown (`#sel-job`), the 4 steps and the next step button. With no job it says "Select a job or add a new one".
- Steps (`STEPS`, `stepsDone()`): Job added; Inspected = all 8 points marked; Estimated = "Save total to job" pressed; Service date set = "Save next service to job" pressed. Done steps show a tick and "Done". A step is a button that opens its tab.
- Next step (`nextOf()`, `runNext()`): Start inspection, Make estimate, Set next service, then Mark delivered. Shown in the bar and in the Job entry side box.
- A new job is selected as soon as it is saved. Saving a job uses only the form.
- Cost estimate lists the inspection's "Now" and "Soon" parts (`#e-parts`) without prices.
- "Open" in a table row shows the job details box (`details()`, `<dialog id="details">`).
- Delivered (`deliver()`, `warnings()`): if a part is "Now" or a balance is left (saved total minus advance), it asks first, but the user can go on.
- Delete removes the job's `linked` data and clears `sel` if needed. Undo brings them back, and also undoes a saved total or service date.
- Old data and old backups (no `linked`) still load: `merge()` gives every job a link, and the old estimate goes to the job in the old `est.job`. `est.job` is still saved, as a copy of `sel`, for older versions of the page.

## How the code works
- All data is in one object, `S`, saved to `localStorage` under the key `workshop-desk-v1`.
- `load()` reads it, `save()` writes it, `draw()` updates the page, `commit()` does save and draw.
- `merge(o)` puts saved data over the defaults from `fresh()`. Both `load()` and backup restore use it. It copies only known fields, as text, so one damaged value cannot break the page.
- `S.jobs` holds the table rows. `S.seq` is the last job number used. `S.draft` is the half-typed form.
- `merge()` sets `S.seq` to at least the highest job number, so a number is never used twice, even if the saved counter is missing.
- `FIELDS` lists the fields of four tabs (Inspection uses `CHECKS` instead). `CHECKS` lists the inspection points. `COLS` lists the table columns.
- "Delete all" asks first in an in-page box (`ask()`, a `<dialog>`, not `confirm()`), then restarts numbering at 1. Deleting one row does not reuse its number.
- Undo: `snap()` is taken before a change and `undoTo()` right after it. Undo puts back the table, the counter, the jobs' linked data, the selected job and any form boxes the change filled, but keeps anything typed since.
- Sorting (`sortBy`, `sortDir`) is view only. It is not saved, and `S.jobs` keeps its order. Dates sort as dates, and Job and Cost sort as numbers. On phones the headings become a row of sort buttons.
- The tab bar shows a fade and an arrow on a side where more tabs are hidden (`edges()` sets the classes `l` and `r`).
- Backup (Settings tab): "Download backup" saves `{app, version, savedOn, data: S}` (so it includes `sel` and `linked`) as `workshop-backup-YYYY-MM-DD.json`. "Restore backup" checks the file with `readBackup()` and `okJob()`, shows the job count, and asks before it replaces anything. A wrong file shows a message and changes nothing. Undo works after a restore.

## Design
- All CSS is in one `<style>` in `<head>`, in numbered sections. Section 1 holds every colour as a CSS variable, written `light-dark(light, dark)`. The page follows the device's light or dark setting.
- Light: page `#F5F7FA`, cards `#FFFFFF`, text `#0F172A`, small text `#475569`, main `#1D4ED8` (hover `#1E40AF`). Dark: page `#0F172A`, cards `#1E293B`, main button `#2563EB`, blue text `#93C5FD`. Success, warning and danger each have a light and a dark value.
- Red (`--bad`) is only for delete, errors and "Fix now". Meaning never uses colour alone: status labels show the word, inspection choices have icons, and errors have an icon and text. Text contrast is at least 4.5:1 in both themes, and the tests check it.
- Every form, table and result panel is a `.card`. Result panels are `.card.slab`.
- Icons are simple SVGs in CSS variables (`--i-...`), drawn with `mask` on `::before`. That way the code can change a button's text without losing its icon.
- Status labels: the status `<select>` has `data-s="<status>"`, and CSS colours it.
- On desktop, Open, Edit and Delete in the table are icon buttons with a tooltip (`title`) and an `aria-label`. On phones they show their words.
- Hover styles live only inside `@media (hover: hover)`. Pressed (`:active`) styles come after them so they win. Keyboard focus is a 3px outline. Disabled buttons are muted and ignore hover. Transitions take 150ms and change only colour, border or shadow.
- `prefers-reduced-motion` turns off all animations and transitions.
- Pictures (look only):
  - Header: an original SVG drawing of a workshop (`header svg.scene`: garage doors, a car on a lift, tools, tyres) under a dark blue cover (`--shade`), with white text. On phones the header is smaller and hides the subtitle.
  - Splash: the road photo (`--photo-road`) under the same cover.
  - "No jobs yet" box: the mechanic photo (`.empty-pic`, `--photo-mechanic`).
  - Forms, tables and result cards keep their plain background.
  - The photos are WebP files stored as base64 in section 13 of the CSS, so the page works offline. Together they are about 156 KB (the limit is 500 KB).
- Car animations: one original side-view car drawing (`svg.car`, wheels in `.wh`). Every move plays once, uses only `transform` and `opacity`, and never takes clicks (`pointer-events:none` on the roads).
  - Splash: the car drives across a road line in 1.2 s, wheels turning.
  - Header: the car drives slowly along the road line at the bottom once (3.6 s), then parks.
  - Job added: a car drives into the message (`toast(msg, undo, 'in')`). Delivered: it drives away (`'away'`).
  - Progress steps: the small car (`#wb-car`, CSS variable `--at`) moves to the job's current step. It is hidden on phones, where the steps are 2 by 2.
  - The CSS keeps each car's end position as its normal style, so with reduced motion the cars just stand still where they end.
- Splash screen (`#splash`): shows the icon, the workshop name and a loading line once per browser session (`sessionStorage` key `workshop-splash`). A click or any key skips it. CSS fades it out after 1.2 s by itself, so it can never get stuck, even if a script fails. With reduced motion it just disappears after 1.2 s.

## Photos (free licences, from Wikimedia Commons)
| Where | Photo | Author | Licence |
|---|---|---|---|
| Splash screen | [Driving Going-to-the-Sun Road at Sunset](https://commons.wikimedia.org/wiki/File:Driving_Going-to-the-Sun_Road_at_Sunset_(50047388238).jpg) | Glacier National Park Service (GlacierNPS), 2018 | Public domain (work of the US National Park Service, `PD-USGov-NPS`) |
| "No jobs yet" box | [Mechanic repairing car engine](https://commons.wikimedia.org/wiki/File:Mechanic_repairing_car_engine.jpg) | Bembety, 2024 | CC0 1.0 (public domain dedication) |

- Both were cropped: the mechanic photo shows only the hands and engine (no face, no text on parts), and the road photo keeps the sharp left part.
- The originals are kept outside the project, in the `photos` folder next to it, so they are not published.
- The header picture is an original drawing, because no good CC0 or public domain workshop photo was found.

## Tests
- `node tests/test.mjs` runs all checks in a separate headless Chrome profile (your own browser data is not touched). Screenshots go to the temp folder (`workshop-test-output`).
- `node tests/requirements.mjs` checks the team lead's 6 requirements and prints PASS or FAIL for each (set `HEADED=1` to watch it).
- The checks cover the pictures (inside the page, under 500 KB, nothing loaded from outside), text contrast over the brightest part of each picture, the car animations (play once, short, transform and opacity only), reduced motion, offline use, features, the job workflow and its links (per-job data after a refresh, delete and undo, backup, old data), the refresh rule, backup, sorting, the splash screen, hover, pressed, focus and disabled styles, text contrast in light and dark, and layout at 360, 768, 1366 and 1920px.

## When changing it
- Keep the storage key and the existing field names, or convert old data, so saved rows still load. If you add a field, add it to `fresh()` too, or `merge()` will drop it.
- Pass user text through `esc()` before putting it in HTML.
- Test the refresh rule again after any change to the form, table or storage.
- Google Fonts (Inter) is the only outside resource. Offline, the page uses the system font.
- New colours go into section 1 as variables. Run the tests to check contrast in both themes.
