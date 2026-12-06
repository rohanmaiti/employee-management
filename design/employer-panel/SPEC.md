# Employer Panel: Build Spec

This folder holds the approved design for the employer portal and the spec for building it.

| File | What it is |
|---|---|
| `employer-panel-design.html` | **The approved design.** One self-contained file with sample data. Open it in a browser and click through it. It is the visual source of truth. |
| `SPEC.md` (this file) | What every screen does, the rules behind the numbers, and the API the React app needs. |

## 0. How to use this spec

1. **Match the design exactly.** Every colour, spacing value, radius, font size, shadow, icon, label, order of elements and breakpoint behaviour must match the HTML file. Read its `<style>` block for exact values; do not eyeball them. When this spec and the HTML disagree about **looks or copy**, the HTML wins. When they disagree about **behaviour, data or the API**, this spec wins.
2. **Check against it.** Open the design and the React page side by side at **1440×900**, **1024×768** and **375×812** (mobile), for every screen and every modal, and compare.
3. **Find a screen's code.** Each section below names the JS function in the HTML that renders that screen (for example `viewEmployee`). Read it for the exact markup and copy.
4. **Follow the project rules.** All project rules in the root `CLAUDE.md` still apply: build step by step, tenant isolation with 404, `Decimal` money, Alembic migrations, `make gen-client`, `t()` for every string in **both** `en.json` and `bn.json`, and pytest coverage including the "other employer gets 404" case for every new route.
5. **Resolve the conflicts first.** Section 1 lists where this design changes the rules in `revised-plan.md` and `CLAUDE.md`. Update those documents and the `implementation_plan/` steps they touch before building the affected parts.

---

## 1. Decisions this design makes (changes to the current plan)

| # | Topic | Current plan | Approved design | Action |
|---|---|---|---|---|
| D1 | Overtime pay | OT is paid at the same hourly rate | A separate **overtime rate per hour** (`ot_rate`). If it is empty, it equals the hourly rate. `earned = regular_hours × rate + overtime_hours × ot_rate` | Add `ot_rate` (nullable) to `groups` and `employments`. Freeze both `rate` and `ot_rate` on each attendance row. |
| D2 | Default OT hours | `default_ot_hours` on groups and employments | **Removed.** OT always prefills as 0 | Drop the field from the UI and API (keep the column nullable or remove it with a migration). |
| D3 | Group terms | Employee's own value overrides the group's | **Group members are locked to the group's terms.** Only employees with no group have their own terms | Effective terms are the group's if `group_id` is set, otherwise the employment's own. Removing someone from a group copies the group's current terms onto their employment. |
| D4 | Group membership | At most one group | Same, and enforced in the UI: people already in a group are shown disabled ("Already in X") | Server rejects adding an employment that already has a group (409). |
| D5 | Attendance status | `present | absent | leave` | **Present or absent only. No leave.** Everyone not marked present is absent | Remove `leave`. |
| D6 | Attendance editing | (unspecified) | **Only today can be marked or edited.** Past days are read only (a "locked" banner) | Server rejects writes for any date other than today (employer's timezone, Asia/Kolkata) with 409. |
| D7 | Void | Corrections are a void plus a new payment | **No void option anywhere in the UI.** Payments are final | Do not build a void endpoint or button. Keep `payments.voided_at` in the schema for later; all sums ignore voided rows. |
| D8 | Aadhaar | Store only the last 4 digits | The form takes the **full 12-digit Aadhaar**; the profile shows it masked (`XXXX XXXX 1234`) with **Show / Hide** | ✅ **Owner decision (6 Dec 2026): store the full Aadhaar.** Replace `employees.aadhaar_last4` with `aadhaar_number` (12 digits, nullable), migrating existing last-4 values into a separate `aadhaar_last4` that stays for display and search. Encrypt the full number at rest (application-level, key from env), return it only from `GET /employees/{id}` to the employer who can see that employee, and send only the masked form everywhere else (lists, lookup, search). Never log it. |
| D9 | Group colour and history | Not in the plan | Each group has a **colour** (8 swatches), and the group page shows a **settings history** timeline | Add `groups.color` and a `group_events` table. |
| D10 | Dashboard cards | Includes "total overpaid" | **No overpaid/advance card** on the dashboard or the Payments page | — |

---

## 2. Design system (copy these exactly)

Put the CSS variables from the HTML `:root` into the Tailwind theme (or a global CSS file) under the same names.

```
--bg:#f6f7fb  --surface:#fff  --surface-2:#f9fafc  --border:#e6e8ef  --border-strong:#d5d9e2
--text:#111827  --text-2:#374151  --muted:#6b7280  --faint:#9ca3af
--primary:#5fae7c  --primary-hover:#3f9b61  --primary-600:#8cc7a1
--primary-50:#eef7f1  --primary-100:#d9eee1  --primary-ink:#2f7a4b   (text colour for green-on-light)
--ring:rgba(63,155,97,.22)
--green:#16a34a --green-50:#f0fdf4  --red:#dc2626 --red-50:#fef2f2  --amber:#d97706 --amber-50:#fffbeb
--blue:#0284c7 --blue-50:#f0f9ff  --slate-50:#f3f4f6  --violet:#7c3aed --violet-50:#f5f3ff
--radius:14px (cards)   buttons/inputs 10px   modals 18px   pills 999px
--shadow:0 1px 2px rgba(17,24,39,.04),0 1px 3px rgba(17,24,39,.06)
--shadow-lg:0 24px 60px -12px rgba(17,24,39,.28)
--sidebar:250px  --topbar:62px (56px under 900px)
font: Inter, ui-sans-serif, system-ui, …, "Noto Sans Bengali"; body 14px/1.45
```

- **Icons:** the inline SVGs are [Lucide](https://lucide.dev) icons with stroke width 2. Use `lucide-react` with the same shapes: LayoutDashboard (custom 4-rect), Users, Layers, CalendarCheck, Wallet, Plus, Search, ChevronLeft/Right/Down, X, Check, Lock, ArrowLeft, TriangleAlert, Pencil, Phone, Mail, IdCard, Banknote, History, TrendingUp, UserPlus, LogOut, Ban, Info, Link, UserCheck, UserX, Hourglass, Coins, Settings, Filter.
- **Money:** Indian grouping, no decimals unless needed: `₹1,23,456`. Negative values use a true minus sign: `−₹500`. Use `toLocaleString('en-IN')`, as in `money()` in the HTML.
- **Phone display:** `+91 98765 43210`.
- **Dates:** `niceDate` = `6 Dec 2026`, `shortDate` = `6 Dec`, `relDate` = `Today` / `Yesterday` / short date, `longDate` = `Sunday, 6 December 2026`.
- **Avatars:** initials (first 2 words) on a colour pair picked by hashing the name (`avatar()` in the HTML). The 8 pairs are in `PALETTE`. Sizes: 28 (sm), 36, 56 (lg).
- **Group colours (8 swatches):** `#0ea5e9 #8b5cf6 #f59e0b #e11d48 #10b981 #6366f1 #f97316 #64748b`. A new group takes the next colour in this list by default.
- **Balance tag** (`balTag`), used wherever a person's balance is shown:
  - positive → amber `₹X pending`
  - negative → blue `₹X overpaid`
  - zero → green `Settled`
- **Tones:** pending/due = amber, advance/overpaid = blue, settled/present = green, absent = red, group payment = violet, individual payment = brand green pill.
- **Breakpoints:**
  - `≤1180px`: two-column grids stack; attendance hours move under the name; the dashboard has 3 KPI columns.
  - `≤900px`: sidebar hidden, bottom tab bar shown, breadcrumbs hidden, global search widens.
  - `≤720px` (mobile): tables become plain lists (`.list-m`); modals become bottom sheets with a drag handle; the language switcher is hidden; KPI cards go to 2 columns and some are hidden (each screen says which).
- **Hover vs touch:** hover styles exist only under `@media (hover:hover) and (pointer:fine)`. On touch (`hover:none`) or `≤720px`, ghost and icon buttons get a visible resting background (`--slate-50`), and taps give `:active` feedback. Nothing may depend on hover to be visible or usable. The tap highlight colour is transparent.
- **Toasts:** dark, bottom-right (above the tab bar on mobile), 3.6 s, with a check icon, a message and an optional second line.

---

## 3. App shell

Rendered by the static markup at the top of `<body>`, plus `renderNav` and `route`.

- **Routes:** these map onto the existing React routes under `/employer`:
  - `/employer` (Dashboard)
  - `/employer/employees` and `/employer/employees/:employmentId`
  - `/employer/groups` and `/employer/groups/:groupId`
  - `/employer/attendance`
  - `/employer/payments`
  - The add-employee **route** (`employees/new`) is replaced by the **modal** in the design.
  - An unknown or foreign id renders the "not found" card (`notFound()`). The API returns 404 for these.
- **Sidebar (desktop):**
  - The brand mark is a gradient square with "K", followed by the product name and "Employer portal".
  - Then the "Menu" label and 5 nav items with icons. The active item is light green with green ink.
  - At the bottom is a **Today's attendance** card ("{present} of {total} present today" and a **Mark attendance** button), then the employer avatar, name, "Employer · Google sign-in" and a sign-out icon button.
- **Top bar:**
  - On the left, breadcrumbs (Section › Name on detail pages).
  - In the centre, a **global search** with a ⌘K hint.
  - On the right, the EN / বাং switcher and the employer avatar.
  - The bar is sticky and translucent with a blur.
- **Global search:**
  - Debounced, from 1 character. A digit query of 3 or more characters also matches phone numbers.
  - The dropdown has an "Employees" section (up to 6 rows: avatar, name, phone · group, balance tag) and a "Groups" section (up to 3 rows: colour square, name, members · rate).
  - Keys: ⌘/Ctrl+K focuses the search; ↑/↓ moves the highlight; Enter opens the highlighted row; Esc closes and clears.
  - With no results it shows "No employees or groups match".
- **Bottom tab bar (≤900px):** 5 icons with labels, fixed, with safe-area padding.
- **Employer name:** comes from `/auth/me`. "Sarkar Construction" in the design is sample data.

---

## 4. Screens

### 4.1 Dashboard (`viewDashboard`, `chartSVG`)

- **Header:**
  - An eyebrow with `longDate(today)`.
  - A greeting by local time: before 12:00 "Good morning 👋", before 17:00 "Good afternoon", otherwise "Good evening".
  - The sub line "Here's how {employer} is doing today."
  - Actions: **Mark attendance** (outlined, goes to Attendance) and **Pay now** (primary, opens the Pay now modal).
- **4 KPI cards** (equal height, `grid-auto-rows:1fr`):
  1. **Total money paid**: all-time sum of payments. Foot: "{₹ this month} this month".
  2. **Total due**: sum of positive balances of active employees. Foot: "{n} employees to pay".
  3. **Active employees**: count. Foot: "{groups} groups · {inactive} inactive".
  4. **Today's attendance**: `{present} / {active}`, with a green/red bar and the foot "{absent} absent". Clicking it goes to Attendance.
- **Chart card "Monthly total vs monthly paid"** (hidden on mobile):
  - Last 6 months including the current one, labelled "(so far)".
  - Grouped bars: monthly total earned in `#5fae7c` and monthly paid in `#cde8d7`, with ₹k gridlines and a legend.
  - Build it with Recharts, styled to match the SVG.
- **Two cards side by side:**
  - **Recent payments:** "Cash · latest first", with a **View all** link. Shows the 6 latest payments: avatar, name, "relDate · Individual" or "Group · {group}", and the amount.
  - **Highest dues:** "Earned minus paid". Shows the top 6 positive balances: avatar, name (links to the profile), group, amber amount and a **Pay** button that opens Pay now preselected. Empty state: "Everyone is settled 🎉".

### 4.2 Employees list (`viewEmployees`, `empListHTML`)

- **Header:** "Employees" with "{active} active · {inactive} inactive" and an **Add employee** button.
- **Toolbar:**
  - Search by name or phone.
  - Group select: All groups / each group / No group.
  - Segmented control: Active / Inactive / All. The default is Active.
- **Table columns:**
  - Employee: avatar, name (plus an "Inactive" pill if inactive), phone.
  - Group chip.
  - Rate / hr.
  - OT rate / hr.
  - Work hrs.
  - Today: a Present or Absent pill, or "—" if inactive.
  - Due: balance tag.
- A row click opens the profile.
- **Mobile:** one row per person: avatar, name, a meta line "group · ₹rate/h · Present today | Absent today", and the balance tag on the right.
- **Empty state:** "No employees match. Try a different name, phone or filter."
- No pagination is shown. Fetch with `page_size=100`, filtering on the server.

### 4.3 Add / Edit employee modal (`employeeForm`, `checkPhone`, `syncTermFields`, `saveEmployee`)

The modal is large. Its fields, in order:

1. **Phone number:** `+91` prefix, up to 10 digits. On a new employee, every keystroke looks the phone up (`GET /employees/lookup`):
   - **Already my employee:** a warning banner "{name} is already your employee", "Nothing to add.", and an "Open their profile" link. **Every field below is disabled and greyed out, and the save button is disabled.**
   - **In the system, not mine:**
     - The *Personal details* section is hidden.
     - An "Existing person found" card shows the avatar, name, masked phone, email, masked Aadhaar and a "Will be linked" pill.
     - The button changes to **Link employee**.
     - Group & wage terms stay editable.
   - **Not found:** a normal create.
2. **Personal details:** Full name (required), Email (optional), Aadhaar number (optional, auto-formatted as `1234 5678 9012`, exactly 12 digits if given; see D8).
3. **Group & wage terms:**
   - The Group select defaults to "No group — set own terms".
   - Three fields: **Rate / hr** (₹), **Overtime rate / hr** (₹, placeholder "Same as rate"), **Work hours / day** (default **8**).
   - While the user types the rate, the OT rate **mirrors it live** until the user edits the OT field themselves.
   - Picking a group fills in the group's values and **disables all three** fields, with lock icons on the labels.
4. **Joining date:** create only. Defaults to today; dates after today are not allowed.

- **Validation:** fields that fail get a red border plus the toast "Please fix the highlighted fields". Without a group, the rate and work hours are required.
- **Edit mode:** title "Edit employee", the name as the sub line, button **Save changes**, toast "Employee updated" / "New terms apply from the next attendance. Past days are unchanged."
- **On create:** go to the new profile and toast "{name} added" (or "{name} linked to your business").

### 4.4 Employee profile (`viewEmployee`, `calendarHTML`, `dayDetailHTML`, `empPayListHTML`)

Order: back link "All employees" → profile card → 3 summary cards → [calendar | payments].

- **Profile card:**
  - Large avatar, name, and an Active (green dot) or Inactive pill.
  - Facts: phone, email, Aadhaar (masked, with Show/Hide), joined date, and the **group chip as plain, non-clickable text**.
  - Actions: **Edit** (opens the edit modal) and **Deactivate** (red outline) or **Reactivate**.
  - **Mobile:** collapsed by default. Only the avatar, name and pill show, with the text "Personal details" and a chevron. A tap expands the facts as a column, with the action buttons below; the chevron rotates.
- **Summary cards** (3 equal; on mobile the Due card is full width and the other two sit side by side):
  1. **Due card.** Its background is tinted by state:
     - **Due to pay** (balance > 0): yellow card `#fef6dc` / border `#f8dc8a`, brown text. Foot: "Earned ₹X − paid ₹Y".
     - **All settled** (balance = 0): green card `#eaf6ee` / `#b9dfc6`. The label stays "Due to pay"; the value is "All settled".
     - **Advance paid** (balance < 0): blue card `#e8f4fd` / `#b6dcf6`. The value is the absolute amount. Foot: "Paid ahead · adjusts against future work".
     - A **Pay now** primary button (active employees only) opens Pay now preselected.
  2. **Total paid:** all-time. Foot: "{n} payments · last {relDate}".
  3. **Wage terms:** `₹rate /h`. Foot: "OT ₹x/h · {h}h a day · {Group} group" or "own terms".
- **Calendar card** (left column, wider: `1.15fr` vs `1fr`):
  - Month header with prev/next (next is disabled at the current month), legend, and "Tap a day for details".
  - Mon–Sun grid; cells are at least 70px tall (50px on mobile).
  - Present days are green (`#dcfce7`), absent days red (`#fee2e2`), days after today or before joining are dashed and not clickable, and today has a dark inset ring.
  - A cell shows the day number, "+2h OT" (violet) and "₹2,000 paid" (blue).
  - **Clicking a day** selects it (green ring) and fills a **day detail** box under the grid:
    - The date (weekday, day, month) with a status pill: Present, Absent, "No record", or Absent for an unmarked today.
    - Three cells: Hours (`8h + 2h OT`), Earned, Paid.
    - The notes of payments made that day.
    - The default selection is today.
  - Month summary line: "Present n · Absent n · OT nh" | "Earned ₹ · Paid ₹".
  - There is **no attendance log table**.
- **Payments card** (right column; full-bleed on mobile):
  - Header "Payments" with "{₹total} paid in total", and **Clear filters** when any filter is set.
  - A filter grid with **From** and **To** dates and **Min amount** / **Max amount** (₹). It is 4 columns on desktop and 2×2 on mobile.
  - Table columns: Date, Type (Individual pill, or violet "Group · {name}"), Note, Amount. A row click opens the payment detail.
  - On mobile: a header row "Date | Amount" and list rows.
  - **Total row** (highlighted): light green background, a 2px green top border, bold green text and a 19px amount. It reads "Total · {n} payments", or "· {filtered} of {all} payments" when filtered.
  - **Paginated** 5 per page, with a pager "1–5 of 8 · Page 1 of 2" and prev/next icon buttons (hidden when there is only one page).
  - Empty states: "No payments yet", and "No payments match these filters" with Clear filters.
- **Deactivate:** a confirm dialog "Deactivate {name}?" explaining that they won't appear in attendance or group payouts and that history and the due are kept. Toast "{name} deactivated". **Reactivate** needs no confirm.

### 4.5 Groups list (`viewGroups`)

- **Header:** "Groups", "Members get the group's wage terms. A person can be in one group at most.", and **Create group**.
- **Info banner** when active employees have no group: "{n} employees aren't in any group" followed by their names.
- **Card grid** (min 290px):
  - A 6px colour strip, the name, and "{n} members · created {short date}".
  - An avatar stack of up to 4 plus a "+n" bubble.
  - 3 stat tiles: rate / hr, OT / hr, work / day.
  - A footer with "Due" and the amber total pending, or "All settled".
  - Hover lift on desktop only.
- A final **dashed "New group" card**. On touch screens it shows its green state permanently.

### 4.6 Create group modal (`openCreateGroup`, `createGroup`)

- **Fields:**
  - Group name.
  - Colour swatches.
  - Wage terms: Rate / hr, Overtime rate / hr (mirrors the rate live until edited), Work hours / day (default 8).
  - **Members:** a checklist of active employees. People already in another group are shown disabled with "Already in {group} — remove there first".
- Name, rate and work hours are required.
- After creating, go to the group page and toast `Group "{name}" created`.

### 4.7 Group detail (`viewGroup`)

- **Header:** a colour tile with the layers icon, the name, and "{n} members · created {date}". Actions: **Add members** and **Pay group** (primary, opens the Pay now modal in group mode).
- **4 KPI cards:**
  - Members (foot "₹rate/h · OT ₹/h").
  - Total paid (all time).
  - Paid this month (foot: month name and year).
  - Total pending (foot "₹x overpaid" or "No advances").
- **Left column:**
  - **Default wage terms** form: Rate / hr, Overtime rate / hr (mirrors live unless the group already has its own OT rate), Work hours / day, and **Save terms**. Saving opens a confirm dialog "Update group terms?" that shows a diff (`Rate: ~~₹110/h~~ → ₹120/h`), "All {n} members get the new terms from their next attendance." and a lock note "Past attendance keeps the rate it was saved with." Toast: "{group} terms updated" / "Recorded in settings history."
  - **Settings history** timeline, newest first. Dot styles: created (dark), update (green), members (violet). Each entry shows a title, "{date} · by you", diff chips and an optional note.
- **Right column:**
  - **Members** table: Employee, Rate / hr, Payment (balance tag), and a **Remove** button (red outline, always visible). Remove confirms "Remove {name} from {group}?": "They'll stay your employee with no group. Their current terms (…) are kept as their own." A row click opens the profile.
  - **Group payouts** list: date, "{n} employees · note", total. A click opens the batch detail modal.
- **Add members modal:** sub line "They'll be paid ₹x/h · OT ₹y/h · {h}h a day." Same checklist rules as Create group; button **Add selected**.

### 4.8 Attendance (`viewAttendance`, `attRowHTML`, `renderAttBar`, `confirmAttendance`)

The model: **everyone is absent by default; tick who is present.** No "not marked" state appears anywhere.

- **Header** (one line on mobile):
  - "Attendance", with the sub line "Tick everyone who is present — hours are prefilled. Everyone else is absent." on desktop, or "**5** present · **10** absent" on mobile.
  - On the right, the date control: prev-day button, date input (max today), next-day button (disabled on today), and the pill "Today · editable" (desktop), or a **Today** button when viewing a past day.
- **Past day:**
  - Lock banner: "{long date} is locked. Only today's attendance can be marked or edited."
  - All rows are read only: a status icon, pill, hours and OT pill.
  - Days with no row show "Nothing recorded".
- **KPI cards** (hidden on mobile):
  - Total employees.
  - **Present** (clickable filter; foot "x% of workforce").
  - **Absent** (clickable filter; foot "Everyone not marked present").
  - **Wages for the day** (foot "{n}h overtime included" or "No overtime").
- **Toolbar:**
  - Search, plus a group select. On mobile they share one row and the select is 110px wide.
  - Chips All / Present / Absent with counts (hidden on mobile).
- **Sticky action bar** (today only, sticks under the top bar):
  - A select-all checkbox ("Select all" label on desktop).
  - Info text: "**4 present** · ₹3,840", or "Tick who is present", or "Today is saved 🎉".
  - A primary **Make present (4)** button, disabled when there is nothing to save.
- **Header row:** checkbox column | **Name** | **Hours** | **Earned**. On mobile only Name and Earned show.
- **Editable row** (today, not yet saved as present, or being edited):
  - Checkbox, avatar, name, and "group · ₹rate/h".
  - When ticked, the row turns light green and shows two steppers: **Regular** (prefilled with work hours) and **Overtime** (violet, prefilled with 0), each −/+ in 1h steps, clamped to 0–24.
  - The earned amount updates live.
  - Unticked rows show "Absent" (desktop only; on mobile the line is hidden so rows stay 1–2 lines).
  - Clicking anywhere on the row toggles it.
- **Saved present row** (today): a green check icon, the Present pill, hours and OT pill, the earned amount, and an **Edit** button. Edit turns it back into an editable row (prefilled with the saved hours) with a bordered **Cancel** button (× icon). If they are unticked while editing, the save changes them to absent.
- **Make present** opens a confirm "Make present?":
  - The long date, then a list of each person with "8h × ₹120 + 2h OT × ₹150" and their amount.
  - A warning listing anyone being changed to absent.
  - A summary of Present count, Overtime hours and "Earned today".
  - The button is **Confirm**.
  - Validation: each person's hours total must be 1–24, otherwise the toast "Check hours for {name}".
  - After saving, the saved rows flash, and the toast reads "{n} marked present" / "₹X earned today".
- **Mobile layout target:** the list must start within the **top third** of a 375×812 screen (about 267px). Achieve this with the one-line header, the one-row toolbar, hidden chips and hidden KPI cards.

### 4.9 Payments (`viewPayments`, `payListHTML`, `openPayFilters`)

- **Header:** "Payments", with the sub line "Cash payments to one employee or a whole group." (desktop). Actions: **Pay a group** (outlined) and **Pay now** (primary).
- **KPI cards (3, desktop):**
  1. **Paid**: the card's label is a small select with the options "Paid · Last 7 days / This month / Last month / Last 3 months / All time" (default This month). Value: the sum in that range. Foot: "{n} payments".
  2. **Total due**: foot "{n} employees".
  3. **Group payouts**: count of batches. Foot: "{₹} paid via groups".
- **Mobile:** instead of the cards, one summary line: "[Paid · This month ▾] ₹22,200 · Due ₹73,130".
- **Toolbar:**
  - A **Filters** button with a count badge.
  - A segmented control: All / Individual / Group.
  - Search by employee or group name.
- **Filters modal** ("Filter payments"):
  - Date range: From / To.
  - Amount range: Minimum / Maximum (₹).
  - **Payment includes**: a searchable checklist of employees. It shows individual payments to them and group payouts that included them; a group row's amount then counts **only the selected people's share**.
  - Buttons: **Clear all** and **Apply filters**. Validate that From ≤ To.
  - Active filters show as removable chips under the toolbar ("1 Dec – 6 Dec ×", "₹1,000 – any amount ×", "Rahim Sheikh, Bapi Das ×"), plus **Clear all**.
- **Table columns:**
  - **Paid to**: avatar and name, or for groups a colour tile with "{group} · {n} people".
  - Date (relDate).
  - Type: Individual pill or violet Group pill.
  - Note.
  - Amount.
- Rows are sorted newest first. A click on an individual row opens the payment detail; a click on a group row opens the batch detail.
- **Mobile:** a header row "**Name | Amount**", with list rows showing a meta line "relDate · Individual · note".
- **Total row:** the same highlighted style as on the profile, "Total · {n} payments" with the sum of the visible rows.
- **Empty state:** "No payments match", plus Clear filters when filters are set.
- **There is no void button or voided state anywhere.**

### 4.10 Pay now modal (`openPaymentModal`, `renderPM`, `pmPickerHTML`, `renderPMReview`)

Large modal; a bottom sheet on mobile. Title "Pay now", with the sub line "Cash · {long date}". At the top is a segmented control: **Individual** / **Group payout**.

**Individual:**

- **Employee picker:**
  - A search box over a scrollable radio list of active employees (avatar, name, group, balance tag).
  - **Once a person is picked, the search box and list are replaced** by a person card (avatar, name, phone · group) with a **Change** button that brings the list back.
  - Opening the modal preselected (from a Pay button) starts in the collapsed state.
- **Due box**, toned by state:
  - "Due ₹X" (amber, hourglass icon).
  - "Overpaid ₹X" (blue).
  - "All settled" (green).
- **Amount** (₹, large and bold), prefilled with the full due when positive.
- **Quick chips:** "Full due ₹X" (only when due > 0), ₹500, ₹1,000, ₹2,000.
- **Hint under the amount:**
  - "Due after payment: **₹X**" (amber), or "**all settled**" (green).
  - Paying more than the due shows a banner "Due after payment: ₹X overpaid" / "The extra is an advance, absorbed by future earnings."
- **Note** (optional).
- **Method:** Cash (selected), plus UPI disabled with a "Soon" pill.

**Group payout:**

- A group select ("{name} · {n} members"), with the hint "Prefilled with each person's due. Edit any amount or untick people you aren't paying now."
- **Member list:**
  - Each row has a checkbox, avatar, name, balance tag and a ₹ amount input.
  - The amount is prefilled with the person's positive due, and the row is ticked only if the due is above 0.
  - An unticked row disables its input.
- A summary box "{k} of {n} selected" with the total, then Note and Method.

**Footer:** "Total: ₹X" on the left, then **Cancel** and **Review payment →**.

- Validation: pick an employee; the amount must be above 0; a group needs at least one row with an amount.

**Review step:**

- **Individual:** person, then a summary of Type, Method, Date, Note, **Due before**, **Due after** and "Paying now ₹X".
- **Group:** group header, then a list of "Due before X → due after Y" with each amount, and "Total cash".
- A warning banner: "Check before confirming. Payments can't be edited or deleted once saved."
- Buttons: **← Back** and **Confirm ₹X**.

**After saving:**

- Individual toast: "₹X paid to {name}" / "Due now: … · receipt sent".
- Group toast: "₹X paid to {group}" / "{n} employees · receipts sent".
- Notifications run after commit and never block the payment (existing rule).

### 4.11 Detail modals

- **Payment detail** (`openPaymentDetail`, small): person (name, phone), then a summary of Type, Method, Date, Note and Amount. Only a **Close** button.
- **Batch detail** (`openBatchDetail`): title "{group} — group payout", sub line "date · Cash · note". A list of members and amounts, then "Total paid". Only a **Close** button.

---

## 5. Business rules (server is the source of truth)

- **Effective terms** of an employment:
  - In a group: `rate = group.rate`, `ot_rate = group.ot_rate ?? group.rate`, `work_hours = group.work_hours`.
  - Otherwise: the employment's own values (`ot_rate` empty means the same as the rate).
- **Attendance row:**
  - Fields: `status ∈ {present, absent}`, `regular_hours`, `overtime_hours`, and the frozen `rate` and `ot_rate`.
  - `earned_amount = regular_hours × rate + overtime_hours × ot_rate`.
  - Absent rows have 0 hours and 0 earned.
  - Changing terms later never rewrites past rows.
- **Balance** = Σ earned − Σ non-voided payments, computed in SQL and never stored. Above 0 means due; below 0 means advance. Advances are allowed.
- **Payments** are immutable and the method is the `cash` enum. A group payout creates one `payment_batches` row plus one `payments` row per included member.
- **"Today"** uses the Asia/Kolkata date. Attendance writes for any other date are rejected.
- **Tenant isolation:** every query is scoped by `employer_id` through employments and groups. Another employer's id returns **404**.
- **Group features** can be turned off per employer by an admin (`employers.enable_group_features`, CLI only; see `revised-plan.md` §5). When off, every group route and action is **404**, `/auth/me` reports `enable_group_features: false`, and the UI drops the Groups tab (§4.5–4.7), the group filter, column and picker (§4.2, 4.3, 4.8), the profile's group chip (§4.4), "Pay a group", the group-payouts KPI and the "Group" feed filter (§4.9, 4.10). Past group payouts still render in payment history.
- **Phones** are E.164; **emails** are lower-cased. Never log phone numbers or Aadhaar digits.
- **Aadhaar** is stored in full, encrypted at rest (D8). API responses include `aadhaar_masked` (`XXXX XXXX 1234`) everywhere; only the profile detail also returns `aadhaar_number`, which the UI reveals with **Show**.

---

## 6. API

All routes are under `/api/v1` and need an employer session. Ids are **employment ids** for people. Money is a decimal string in JSON. After adding routes, run `make gen-client` and use the generated types; do not hand-write them.

### 6.1 Existing (Step 2): keep, then extend

| Method | Path | Notes |
|---|---|---|
| GET | `/employees/lookup?phone=` | Drives the add-modal states. `match.employment_id` set means "already your employee". |
| POST | `/employees` | Create (`EmployeeCreate`) or link (`EmployeeLink`). **Extend:** accept `group_id`, `rate`, `ot_rate`, `work_hours` and `joined_at` in the same call. |
| GET | `/employees?search=&status=&group_id=&page=&page_size=` | **Extend:** add a `group_id` filter (`none` = no group). Each item adds `effective_terms`, `balance` and `today_status` (`present` / `absent`). |
| GET | `/employees/{id}` | **Extend** with `effective_terms`, `earned_total`, `paid_total`, `balance`, `payments_count` and `last_payment_date`. |
| PATCH | `/employees/{id}` | **Extend** with `group_id`, `rate`, `ot_rate` and `work_hours`. Moving into or out of a group writes `group_events`. |
| POST | `/employees/{id}/deactivate` · `/reactivate` | As is. |

`effective_terms`: `{ rate, ot_rate, work_hours, source: "group" | "own", group: {id, name, color} | null }`

### 6.2 Employee profile data

| Method | Path | Response |
|---|---|---|
| GET | `/employees/{id}/calendar?month=YYYY-MM` | `{ month, days: [{date, status, regular_hours, overtime_hours, earned, paid}], summary: {present, absent, ot_hours, earned, paid} }`. Only days with a row or a payment are listed. |
| GET | `/employees/{id}/payments?from=&to=&min=&max=&page=1&page_size=5` | `{ items: [{id, date, amount, note, method, batch: {id, group_id, group_name} | null}], total, total_count_unfiltered, total_amount, page, page_size }`. `total_amount` is the sum over **all filtered rows**, not just the page. |

### 6.3 Groups

| Method | Path | Notes |
|---|---|---|
| GET | `/groups` | `[{id, name, color, rate, ot_rate, work_hours, created_at, member_count, member_preview: [{employment_id, name}] (first 4), due_total}]` |
| POST | `/groups` | `{name, color, rate, ot_rate?, work_hours, employment_ids?}`. The name is unique per employer. Members must have no group (409 otherwise). Writes a `created` event and a `members` event. |
| GET | `/groups/{id}` | Group, plus `kpis {member_count, paid_all_time, paid_this_month, pending_total, overpaid_total}`, plus `members: [{employment_id, name, balance}]`. |
| PATCH | `/groups/{id}` | `{name?, color?, rate?, ot_rate?, work_hours?}`. Writes an `update` event with `changes: [{field, from, to}]`. |
| GET | `/groups/{id}/events` | Settings history, newest first: `[{kind: created|update|members, title, note, changes, created_at}]`. |
| POST | `/groups/{id}/members` | `{employment_ids}`. Clears the members' own terms. 409 if any of them is already in a group. |
| DELETE | `/groups/{id}/members/{employment_id}` | Copies the current group terms onto the employment, then ungroups it. |
| GET | `/groups/{id}/payouts` | `[{batch_id, date, note, employee_count, total}]` |

### 6.4 Attendance

| Method | Path | Notes |
|---|---|---|
| GET | `/attendance?date=YYYY-MM-DD&search=&group_id=` | `{ date, editable: date == today, summary: {total, present, absent, wages, ot_hours}, rows: [{employment_id, name, group, effective_terms, record: {status, regular_hours, overtime_hours, earned} | null}] }`. The roster is active employments with `joined_at ≤ date`. |
| PUT | `/attendance/today` | `{ present: [{employment_id, regular_hours, overtime_hours}], absent: [employment_id] }` where `absent` lists previously-present people being unticked. Upserts the rows, freezing the rate and OT rate. Validates each total is within 1–24 and that each id is an active employment of this employer. Any date other than today → 409. Returns the same shape as GET. |

### 6.5 Payments

| Method | Path | Notes |
|---|---|---|
| GET | `/payments/summary?range=week|month|last_month|quarter|all` | `{ paid_in_range, count_in_range, due_total, due_count, batch_count, paid_via_groups }` |
| GET | `/payments/feed?type=all|individual|group&search=&from=&to=&min=&max=&employment_ids=1,2` | `{ items: [{kind: "individual", id, date, amount, note, employment: {id, name}} | {kind: "group", batch_id, date, note, group: {id, name, color}, people_count, amount}], count, total_amount }`. For group items, when `employment_ids` is given, `amount` is the selected people's share. The amount filter applies to that amount. |
| POST | `/payments` | `{employment_id, amount > 0, note?, method: "cash"}` → payment plus the new `balance`. Triggers a notification after commit. |
| POST | `/payment-batches` | `{group_id, note?, items: [{employment_id, amount > 0}]}`. Every item must be an active member of that group. Returns the batch, its total and the members' new balances. |
| GET | `/payments/{id}` · `/payment-batches/{id}` | Detail modals. |

### 6.6 Dashboard and search

| Method | Path | Notes |
|---|---|---|
| GET | `/dashboard` | `{ paid_all_time, paid_this_month, due_total, due_count, active_count, inactive_count, group_count, today: {present, active}, months: [{month, earned, paid}] ×6, recent_payments: [...6], highest_dues: [{employment_id, name, group_name, balance}] ×6 }` |
| GET | `/search?q=` | `{ employees: [{employment_id, name, phone, group_name, balance}] ≤6, groups: [{id, name, color, member_count, rate}] ≤3 }`. A digit query of 3 or more characters also matches phones. |

### 6.7 Tests (per route)

- The happy path.
- Validation errors.
- **Another employer's id → 404.**
- Attendance writes for a non-today date → 409.
- Adding a member who is already grouped → 409.
- Balances: an advance gives a negative balance; voided rows (if any) are ignored.
- Earned uses the frozen rates after the group terms change.

---

## 7. Front-end implementation notes

- **Feature folders** under `apps/web/src/features/`: `dashboard`, `employees`, `groups`, `attendance`, `payments`, and `search` for the global search. Replace the current `PlaceholderPage`s and the `employees/new` page with what this spec describes.
- **Data fetching:** TanStack Query, with query keys per resource. After any payment, attendance save or terms change, invalidate the related balances, the dashboard, the lists and the profile.
- **Shared components:**
  - `Kpi`, `BalanceTag`, `StatusPill`, `GroupChip`, `Avatar`, `Money`.
  - `Modal`, a dialog that becomes a bottom sheet at ≤720px with a handle.
  - `ConfirmDialog`, `Toast`, `Stepper`, `Picker` (single-select search list), `FilterChips`, `Pager`, `TotalRow`.
  - shadcn/ui primitives restyled to the tokens above.
- **Mobile tables:** a table at ≤720px renders as a list (hide `thead`, show the `.m-head` header row where the design has one). Check the design at 375px for each list.
- **i18n:** every visible string goes in `en.json` and `bn.json`, including toasts, empty states, pills and the confirm dialog bodies.
- **Accessibility:**
  - Dialogs: `role="dialog"`, `aria-modal`, focus on open, Esc closes.
  - Rows and day cells that can be clicked are buttons or have `role="button"`, `tabIndex`, and Enter support.
  - The checkbox and stepper buttons have `aria-label`s.
- **Not in the design, so do not add:** void, leave, "not marked" counts, default OT hours, and a dashboard overpaid card.

## 8. Done when

- [ ] Every screen, modal and state in §4 matches the HTML at 1440, 1024 and 375 px wide (compared side by side).
- [ ] All API routes in §6 exist, with tests, and the generated client is used everywhere.
- [ ] The D1–D10 decisions are reflected in `revised-plan.md`, `CLAUDE.md` and the affected `implementation_plan/` steps, including D8 (full Aadhaar, encrypted at rest).
- [ ] Mobile attendance starts the list within the top third of the screen.
- [ ] No element relies on hover on touch devices.
- [ ] `make lint` and `make test` pass.
