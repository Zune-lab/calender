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
Written as patches, not yet on `main`. Apply in this order.
- [ ] `planner-tkb.patch`: show timetable classes in the week view
- [ ] `planner-lich-thi.patch`: show exam blocks in the week view (90 minutes, red border)
- [ ] `planner-thong-ke.patch`: Stats dialog for this week and last week

Rule: blocks that come from the timetable or the exam schedule are fully locked (no drag, resize, edit, delete or tick). Change them by importing again.

Manual checks (login required)
- [ ] Class blocks match the timetable for the selected week
- [ ] Class and exam blocks cannot be changed
- [ ] Stats dialog on desktop and phone
- [ ] New text in both Vietnamese and English

Not done yet
- [ ] Count class hours in Overview and push notifications
- [x] Stats: color names (saved per device), subject deadlines, exam hours
- [x] Long-term stats: 30 days and semester
- [ ] Run `supabase/planner_daily_stats.sql` in the SQL Editor
- [ ] Stats dialog in Vietnamese
