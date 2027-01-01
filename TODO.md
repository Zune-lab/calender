# To do

## Manual checks (login required)
- [x] Planner: create, edit, delete a task; set repeat on an existing task
- [x] Planner popup on phone: open keyboard, open "Color and reminder", scroll to the end
- [x] Subject details: notes, tasks
- [x] Profile: change picture, save, shortcut buttons
- [x] Create lock screen image

## Move to TypeScript
- [x] Enable `checkJs` and `strictNullChecks`
- [x] `core/bg-sync.ts`
- [x] `core/supabase-config.ts`
- [x] `core/shared.ts`, `core/theme.ts` (some `any` left)
- [x] `profile/`
- [x] `home/` (some `any` left)
- [x] `tkb/`
- [x] Enable `strict` flag by flag, including `noImplicitAny` (many `any` left)

## Maintainability and speed
- [x] Split `calendar-5-planner-ui.js`
- [x] Move the UI part of `core/shared.js` to `core/theme.js`
- [x] Measure page load and optimize the slow parts

## Move to ES modules
- [x] `core/`
- [x] `profile/`
- [x] `home/`
- [x] `tkb/js/`
- [x] Replace `onclick="..."` with `addEventListener`
- [x] Remove the `window` bridge
- [x] Update README and outdated comments

## Manual checks after the module move (login required)
- [ ] Log in, log out
- [ ] Change theme, background, accent color
- [ ] Home and timetable show the right data
- [ ] Profile: change picture, save, log out
- [ ] View offline (on the HTTPS deployment)

## English translation
- [x] README, TODO, profile page
- [x] Home page
- [x] Timetable page: static HTML
- [x] Timetable page: text set by the scripts (messages, dialogs, buttons)
- [x] Shared text in `core/` (weekday names, priority labels, errors)
- [ ] Push notifications and server functions (`sw.js`, `supabase/`) — **deferred**: stays Vietnamese until the server knows the chosen language (store it in `push_subscriptions`, send by it from `planner-push-cron`)
- [ ] Mobile apps (`mobile/`)
- [ ] Build and test messages
- [ ] Code comments

## Language switch (default: Vietnamese)
- [x] Timetable page: Vietnamese / English buttons in Settings (`core/i18n.ts`, `core/i18n-vi.ts`)
- [x] Home and profile pages
- [ ] Check both languages in the browser (login required)

## Planner: timetable, exams, statistics
On branch `license`, not yet on `main`.
- [x] Show timetable classes in the week view
- [x] Show exam blocks in the week view (90 minutes, red border)
- [x] Stats dialog: this week, last week, 30 days, semester
- [x] Stats: color names (saved per device), subject deadlines, exam hours
- [x] Run `supabase/planner_daily_stats.sql` on Supabase
- [x] Stats dialog in Vietnamese
- [ ] Count class hours in Overview and push notifications
- [ ] Merge `license` into `main` to deploy

Rule: blocks that come from the timetable or the exam schedule are fully locked. Change them by importing again.

Manual checks (login required)
- [ ] Class blocks match the timetable for the selected week
- [ ] Class and exam blocks cannot be changed
- [ ] Stats dialog on desktop and phone

## Planner: ideas from Google Calendar
- [x] Undo after deleting, dragging or changing the time of one task
- [x] List of unfinished one-off tasks with "move to today"
- [x] Quick add from Vietnamese text ("học toán 7h tối mai 2 tiếng"): type it in the title of a new task
- [ ] Day / 3-day view on phones (on hold)
- [x] Duplicate a task: button in the edit popup, suggests the next day
- [x] Morning summary notification (classes, exams, tasks), 06:00; deploy `planner-push-cron`
- [ ] Search
- [ ] Keyboard shortcuts
- [ ] Export to .ics

Manual checks (login required)
- [ ] Undo on desktop and phone, including a repeating task moved to another day
- [ ] Unfinished list: move to today, then undo
- [ ] Quick add on phone: type a sentence, check date and time, save
- [ ] Duplicate a task (one-off and repeating), check the original is unchanged
