# T12 Roles - plan and contract

Architect, 24 Dec 2026. Docs only, no code. Written against commit `1615408`. Backend builds sections 3 to 6 from this file, Frontend builds section 7 against the types in section 5, the Tester works from section 8.

Binding: `PROJECT_BRIEF.md` (T12, D13, the open item on archiving), `T11_CONTRACT.md` section 2 (reports are finished and don't change here), `ARCHITECTURE.md` sections 3, 5 and 6, `UI_HANDOFF.md` for looks.

## 0. Owner decisions

**Open (1):**

| # | Question | Default | If the owner says otherwise |
|---|---|---|---|
| 4 | **Delete company: hide it at once, let an owner undo it for 30 days, then erase it for good. OK?** During those 30 days the same email can't start a new company. | **Yes** (section 13). | "Erase at once": no undo, no daily job, and the email is free straight away. One wrong click then loses every invoice for ever, so we advise against it. |

**Decided, 24 Dec 2026** (the owner took all three defaults):

| # | Question | Decision |
|---|---|---|
| 1 | Should staff open purchase bills? | **No.** Purchases, supplier balances and payments to suppliers are for owner and admin. Staff keep contacts, items, stock, production, sales and customer payments. |
| 2 | May staff archive or restore a contact or item? | **No.** Owner and admin only, the same as delete. |
| 3 | Who may add people and change roles? | **Only an owner.** An admin runs the business settings but can't give anyone access. |

Roles are fixed in V1; editable roles are V2.

## 1. The one-line rule

The server decides what a person may see and do. A cost that staff may not see is never sent to their browser, and a hidden button is only a courtesy.

## 2. What exists, and what T12 adds

**Built and kept as it is:**
- `Role` = OWNER, ADMIN, STAFF on `Membership`, one row per person per company. Signup makes the first OWNER.
- `authorize(ctx, action)` with the `RULES` list, called by every service from T06 on. The role is read from the database on each request, so a changed role works at the person's next click.
- `getSession` refuses a person with `isActive = false` or an old `authVersion`.
- The owner and admin limits on cancel, reverse, opening stock, company details, recipes and reports.

**Missing today (this task):**
1. No way to add a second person, change a role or stop someone's access.
2. Costs reach staff on item, stock and production screens, in item history, and through all of Purchases (section 4).
3. `setItemActiveAction` and `setContactActiveAction` accept any member.
4. The sidebar shows every entry to everyone, and `/settings` opens for staff.

**No migration for roles.** `User`, `Membership` and `AuditLog` already hold everything needed. Only "Delete company" (section 13) needs one.

**Not in T12:** editable roles or per-module checklists (V2), a person in more than one company, sending email, deleting a person, archiving a company (deleting one is section 13), login rate limits (already planned before the pilot), mobile layouts.

## 3. Who can do what

"Manager" means owner or admin. **Bold** marks a change from today.

| Module | Any member | Manager only | Owner only |
|---|---|---|---|
| T01 Company | read the company details | edit company details, invoice prefix and footer | **delete and restore the company (section 13)** |
| T01 People | own name and password (Profile) | | **see the team, add people, change roles, turn access off and on, new sign-in link** |
| T02 Custom fields | fill them in on forms | manage them in Settings | |
| T03 Contacts | view, add, edit | delete; **archive and restore**; **the supplier balance and bills on the contact page** | |
| T04 Item types and units | pick them on forms | manage them in Settings | |
| T05 Items | view, add, edit | delete; **archive and restore**; **see and set the cost price** | |
| T06 Stock | view, adjust | opening stock, reversals; **see unit cost in the history** | |
| T07 Purchases | **nothing** | **view, save, receive, discard, copy**; cancel | |
| T08 Production | view, save recipes, add, complete and discard orders | archive recipes, cancel a completed order; **see costs** | |
| T09 Sales | view, draft, issue, edit within the T09 limits, print | cancel; zero price; price, rate or customer on an issued invoice; other dates | |
| T10 Payments | receipts from customers: view, record, settle | cancel; take a payment off; **everything about payments to suppliers** | |
| T11 Reports | sales register, stock movement, low stock | the other seven | |

A staff member with no access to a page is sent to `/dashboard`, as the Settings pages do now. A service call returns `FORBIDDEN` with the rule's sentence.

`/settings/company` stays readable for staff, as built, but no menu leads there.

## 4. Costs stay on the server

One function in `authorize.ts`: `canSeeCosts(role)`, which is `isManager(role)`. Every place below uses it. For staff the value is `null`, not `"0"` and not left for the screen to hide.

| Where | What staff get |
|---|---|
| `listItems`, `getItem` | `costPrice: null` |
| `listRecordActivity` for an Item | `costPrice` and `reason` removed from `oldValue` and `newValue` ("cost price from PUR/..." is a reason) |
| `createItem`, `updateItem` | The cost price a staff caller sends is ignored. Create stores 0. Update leaves the column **out of the write**, so a bill received at the same moment can't be overwritten with an old cost. |
| `listStock` | `costPrice: null` |
| `getItemLedger`, and the lines returned by an adjustment | `unitCost: null`. The bill number stays as plain text; it is not a cost. |
| `getOrder`, `listOrders`, `previewCompletion`, and the order returned by every order write | `componentCost`, `estimatedCost`, `unitCost`, `lineCost` are `null`; `costExcludes` is `[]` |
| `contactBalance` | `payable: null` |
| `listPayments` | RECEIVED only, also when "all" is asked for; `PAID` asked for by name is `FORBIDDEN` |
| `getPayment`, `recordPayment`, `allocatePayment`, `listOpenDocuments` with a PAID payment or direction | `FORBIDDEN`: "Only an owner or admin can see payments to suppliers." Checked before a replay is returned. |
| All of `purchases/service.ts` | `FORBIDDEN`: "Only an owner or admin can open purchases." |
| Sales | Nothing to change: no sales result carries a cost. |
| Reports | Nothing to change (T11). |

`listItems`, `getItem` and `listRecordActivity` take a company id, not a `ctx`. They get one extra argument, `showCosts`, **false when left out**, so a forgotten caller hides a cost instead of leaking it.

The history keeps a row whose only change was the cost: it reads "Item updated", with no figure.

T13 (dashboard) and search (`SEARCH_SPEC.md`) use the same rules when they are built.

## 5. Contract for the team module

New module `src/backend/modules/team/` (`schema.ts`, `service.ts`, `actions.ts`), `ctx` first, the usual `{ok,data}` / `{ok:false,error:{code,message,field?}}`. `schema.ts` is committed first; from then on Backend and Frontend work in parallel.

```ts
type MemberStatus = "ACTIVE" | "INVITED" | "OFF";   // INVITED: no password set yet

type TeamMember = {
  userId: string; name: string; email: string; role: Role; status: MemberStatus;
  isYou: boolean; addedAt: string;                  // ISO
  can: { changeRole: boolean; turnOff: boolean; turnOn: boolean; newLink: boolean };
  lockedReason: string | null;                      // why changeRole and turnOff are off, for the tooltip
};
type TeamChange = {                                 // newest first, last 20
  id: string; at: string; byName: string | null; personName: string;
  kind: "ADDED" | "ROLE" | "OFF" | "ON" | "LINK" | "JOINED"; from: Role | null; to: Role | null;
};
type SignInLink = { token: string; expiresAt: string };   // shown once, never stored

listTeamAction():                               { members: TeamMember[]; changes: TeamChange[] }
addMemberAction({ name, email, role }):         { member: TeamMember; link: SignInLink }
changeRoleAction({ userId, fromRole, toRole }): { member: TeamMember }
setAccessAction({ userId, on: boolean }):       { member: TeamMember }
newLinkAction({ userId }):                      { member: TeamMember; link: SignInLink }

// public, no session
setPasswordAction({ token, password, confirmPassword }): { done: true }
```

`members` is ordered by name, then id. There is no paging: a V1 company has a handful of people.

**Codes and sentences**

| Code | When | Text |
|---|---|---|
| `FORBIDDEN` | not an owner | Only an owner can manage people. |
| `INVALID_INPUT` | bad name, email, role or password | the field's own message, with `field` |
| `EMAIL_TAKEN` | the email has a Moppo account | This email can't be added. If they are already on your team list, use New sign-in link. Otherwise use a different email. |
| `LAST_OWNER` | the change would leave no working owner | Your company needs at least one owner who can sign in. Make someone else an owner first. |
| `NOT_ALLOWED` | turning yourself off, or a new link for yourself | You can't do this to your own account. |
| `STALE` | `fromRole` is no longer the person's role | This person's role was changed by someone else. Check it and try again. |
| `NOT_FOUND` | the person isn't in this company | This person isn't on your team. |
| `TOO_MANY` | over 20 adds or links in an hour by one person | Too many tries. Wait an hour and try again. |
| `LINK_INVALID` | a used, old, replaced or changed link | This link has expired or was already used. Ask your company's owner for a new one. |
| `RETRY` | database busy or connection dropped | the shared busy and retry sentences |

`RULES` gains one owner-only action, `people.manage`. Today a rule is `null` or a sentence that means "manager"; the smallest change is an extra `OWNER_ONLY` set of actions that `authorize` also checks.

## 6. How it works

### 6.1 Adding a person

Moppo sends no email in V1. The owner passes on a link, by WhatsApp or in person.

```mermaid
flowchart LR
  A[Owner enters name, email, role] --> B[Moppo adds the person, status Invited]
  B --> C[Owner copies the link and sends it]
  C --> D[Person opens it and chooses a password]
  D --> E[Status Active, person signs in]
```

- `addMember`, in one transaction: create the `User`, create the `Membership`, write the audit row. An existing email is refused, whichever company it belongs to: sign-in opens a person's first company, so one person has one company in V1.
- **"No password yet"** needs no new column: `passwordHash` is set to the fixed `DUMMY_HASH` that login already compares with for unknown emails. No password matches it, and login takes the same time. Move the constant to `src/backend/auth/link.ts`, name it `NO_PASSWORD_HASH`, and use it in both places.
- **The link** is `<site>/set-password#<token>`. The token is a signed text (`jose`, 7 days) holding `userId`, `companyId` and `authVersion`. Rules:
  - It is signed with a **different key** from the session cookie: SHA-256 of `AUTH_SECRET` plus `":set-password"`. Neither can be used as the other.
  - It sits after the `#`, so it never reaches server logs, link previews or other sites. The browser reads it and sends it only with the form.
  - It works once: setting the password raises `authVersion`, and the update runs `WHERE id AND authVersion = token's AND isActive`; zero rows changed means `LINK_INVALID`.
  - The service returns the token; the browser builds the address from its own origin. The server never builds a link from request headers.
- `setPassword` checks the password with the signup rule (at least 8 characters), hashes it like signup, writes `JOINED`, and sends the person to `/login`. It doesn't sign them in.

### 6.2 Forgotten password

"New sign-in link" is the same link for a person already on the team. Making one raises `authVersion`: older links stop working and the person is signed out everywhere. Their old password works until they choose a new one. It is refused for yourself (use Profile) and for someone turned off (turn them on first).

### 6.3 Changing a role, turning access off

- Turn off sets `User.isActive = false` and raises `authVersion`: signed out at the next click. Nothing is deleted, so old invoices and history keep the name.
- Turn on sets `isActive = true`. An unfinished invitation needs a new link.
- A change that changes nothing succeeds and writes no audit row.

### 6.4 The last owner

- A **working owner** is OWNER, `isActive`, with a password set. An invited owner who hasn't joined doesn't count, or a company could lock itself out.
- `changeRole` and `setAccess` run in one transaction: lock the company row (`SELECT id FROM "Company" ... FOR NO KEY UPDATE`), **read the caller's role again**, then the target, then count the working owners left. Two owners who demote each other at the same moment therefore queue: the second is refused.
- An owner may step down while another working owner exists. Nobody can turn off their own access.

### 6.5 Other companies

`User` has no company id, so `db(companyId)` does not protect it. Every write to a `User` here first finds the `Membership` for that user **in this company**, and refuses with `NOT_FOUND` when there is none, or when the person also has a membership elsewhere. Without the second check, an owner could take over an account that another company uses.

### 6.6 Audit

Rows go in the same transaction as the change: entity `Membership`, `entityId` the person's user id, `userId` who did it.

| Action | Old and new value |
|---|---|
| `CREATE` | new: name, email, role |
| `UPDATE` | old and new role |
| `ARCHIVE`, `ACTIVATE` | access off, access on |
| `LINK` (new action name) | nothing; never the token |
| `JOIN` (new action name) | nothing; `userId` is the person |

Rows can't be edited or removed in the app. The last 20 show on the team page; the full log stays in the table.

## 7. Screens

Desktop only, light and dark, from the existing tokens and shared components (`PageHeader`, `RecordTable`, `ConfirmDialog`, `FormField`, `EmptyState`, `PasswordInput`). No new accent colour. No phone layout or checks.

1. **`/settings/team`, "Team & roles"** (the sidebar entry exists, marked "soon"). Owner only.

   ```
   Team & roles                                          [Add person]
   Name            Email               Role     Status
   Asha (you)      asha@example.com    Owner    Active      ...
   Ravi            ravi@example.com    Admin    Active      ...
   Meena           meena@example.com   Staff    Invited     ...

   What each role can do          Recent changes
   Owner  Everything              Asha made Ravi an admin, 2 h ago
   Admin  ...                     Asha added Meena as staff, 1 d ago
   ```

   - Row menu: "Change role", "New sign-in link", separator, "Turn off access" (red) or "Turn on access". It follows `can`. When `lockedReason` is set, the entry is disabled with that text.
   - Status is plain text: Active; Invited in muted text; "Access off" in muted text with the row dimmed.
   - "What each role can do", three lines. Owner: "Everything, including people and roles." Admin: "Everything except people and roles." Staff: "Contacts, items, stock, production, sales and customer payments. No costs, purchases or settings."
2. **Add person** dialog: Name, Email, Role (Staff chosen; each option carries its line above). Button "Add and get link".
3. **Link** dialog, after an add or a new link: the link in a read-only box, "Copy link", and "Send this to Meena. It works once, for 7 days. You won't see it again, but you can make a new one." Close is the only other button.
4. **Change role** dialog: role select. Choosing Owner adds "Owners can do everything, including removing you." Stepping down yourself adds "You will lose access to this page."
5. **Turn off access** confirm: "Turn off access for Ravi? They are signed out at once. Their past work stays. You can turn it on again."
6. **`/set-password`** in the `(auth)` layout, like login: New password, Confirm password, "Save password". No token in the address, or `LINK_INVALID`: the sentence from section 5 and "Go to sign in". After saving: `/login` with "Password saved. Sign in."
7. **Loading:** `/settings/team/loading.tsx`, a table skeleton with 3 rows of the final height and two card skeletons, so nothing shifts. Buttons show progress and can't be pressed twice.
8. **Existing screens for staff:**
   - **Sidebar:** no Buying, no Settings group. An admin doesn't see "Team & roles". `NavLink` gets an optional `for: "manager" | "owner"`; the layout passes the role. The `/settings` page uses the same filter and sends staff to `/dashboard`.
   - **Items:** no Cost price column, detail line or form field. Not "—" and not a disabled box.
   - **Stock history:** no cost; the purchase number is text, not a link.
   - **Production order:** no Cost column, no totals or "Cost per" line, no "Cost excludes" note. The parts table and quantities stay.
   - **Contact:** no supplier side of the balance, no supplier bills card. The page must not call the purchase actions for staff, or it throws.
   - **Payments:** no Paid tab and no supplier payment button. `/payments/new?direction=paid` goes to `/payments`.
   - **Purchase pages:** go to `/dashboard`.
   - A manager's screens don't change.

## 8. Tests

**Database (`npm run test:db`, test branch only), each with OWNER, ADMIN and STAFF:**
1. A table test over every action in `RULES`: who passes and who gets `FORBIDDEN`. An action without a line in the test's table fails, so a new rule can't be forgotten.
2. **Cost sweep:** make an item with cost 777.77, a received bill, an order and a payment to the supplier. Call every read, write and preview in section 4 as staff and search the JSON for `777.77` and for non-null cost keys. The same sweep as owner finds them.
3. Staff update of an item with a made-up cost price: the stored cost is unchanged, also with a bill received in between.
4. Staff archive or restore of an item or contact through the action is refused.
5. Last owner: step down alone refused; an invited owner doesn't count; an owner turned off doesn't count; two owners demoting each other at once leaves exactly one.
6. A person demoted while their request waits for the lock is refused.
7. Link: works once; two submits at once set one password; refused when expired, after a newer link, after a password change, after access is turned off; a session cookie is not a link and a link is not a session.
8. Company B can't list, change, turn off or make a link for company A's people. A person with a second membership is refused.
9. Audit: one row per change, none for no change; no token or password in any row.
10. `EMAIL_TAKEN` for a taken email in this or another company; the 21st add in an hour is `TOO_MANY`.

Existing tests where staff enter bills (`purchases/service.db.test.ts`, about 10 calls) move to the admin, plus one test that staff are refused.

**End to end (Playwright, test DB only, "QA" names, 1280 wide), in `e2e/team.spec.ts`; the seed gains an ADMIN:**
1. Owner adds a staff person, copies the link, opens it in a second browser context, sets a password, signs in; the list shows Active.
2. The used link shows the expired sentence.
3. Owner makes that person an admin: on their next page they see Purchases and Settings, not "Team & roles".
4. Owner turns access off: the person's next click lands on `/login`, and signing in fails with the usual message.
5. The only owner's "Change role" and "Turn off access" are disabled with the reason.
6. Staff sidebar has no Buying or Settings; typing `/purchases`, `/settings`, `/settings/team` and `/settings/item-setup` lands on `/dashboard`.
7. Staff item list, item page, item form, stock history and production order show no cost. The page source, not only the visible text, doesn't contain the item's cost.
8. Staff contact page of a supplier opens without an error, with no supplier balance and no bills.
9. Staff payments: no Paid tab; a supplier payment's address shows no amount.
10. The team page and its skeleton, light and dark.

Payments, sales, reports and role-limits tests must still pass. Three runs in a row, as for T11.

## 9. Security notes for the audit

1. **Cost leaks** are the main risk. Check the data sent to the browser, not the screen: page payloads, action results, previews, replays, error texts, history rows.
2. **Every exported action is a public address.** `setItemActiveAction` and `setContactActiveAction` are the known gaps; look for others that only call `requireSession`.
3. **The link is as good as a password** until it is used. Accepted for V1, with: 7 days, one use, a newer link cancels it, its own key, never logged or audited, `#` not `?`.
4. **An owner can make a link for a person and sign in as them.** The person is signed out, their old password stops working once the link is used, and a `LINK` row stays. Accepted: the owner is trusted.
5. **`EMAIL_TAKEN` tells an owner that an email is registered**, which signup avoids saying. Anyone can sign up and become an owner, hence the limit of 20 an hour. The limit is per server instance, like the export limit, until the database counter planned with the pilot rate limits.
6. **`User` writes are outside the company guard** (6.5). Read that code first.
7. **The Moppo agent** gets its person's role through the same `authorize`. It must not manage people: `people.manage` refuses `source: "AGENT"`.
8. **What this can't stop:** staff see selling prices and quantities by design, and a custom field named "Cost" is visible to everyone. The "What each role can do" card doesn't promise otherwise.

## 10. Work split

One commit per task, and T12 commits never carry T11 changes. T11 is pushed first: push it by its last commit, not the tip of `main`, because T12 docs already sit on top. Nothing is pushed until the owner approves.

| Task | Who | Needs |
|---|---|---|
| S0 Questions 1 to 3 | Owner | done |
| S1 Question 4, and yes to the migration in 13.3 | Owner | |
| B1 `team/schema.ts`: types, codes, sentences; nullable cost fields in the item, stock, order and payment types | Backend | S0 |
| B2 Role rules, `canSeeCosts`, the section 4 list, archive guard; tests 1 to 4 | Backend | B1 |
| B3 Team service, actions, link, last-owner rule, audit; tests 5 to 10 | Backend | B1 |
| F1 Sidebar and page gates; staff versions of the existing screens | Frontend | B1 |
| F2 Team page, dialogs, `/set-password`, skeleton | Frontend | B1 |
| B4 Delete, restore, wipe, migration, daily job; database tests in 13.8 | Backend | S1, B3 (`OWNER_ONLY`) |
| F3 Delete card and dialog, `/restore` | Frontend | S1, the types in 13.4 |
| T1 Seed admin, `team.spec.ts`, three runs | Tester | all of B and F |
| A1 Security review from section 9 | Security | T1 |

- **Backend owns** `src/backend/**`, and passing `showCosts` from the item pages. **Frontend owns** `src/frontend/**` and `src/app/**` for the rest.
- B1 makes cost fields nullable, which breaks the type check on screens that format them. So B1 and F1's null handling land together, or B1 keeps `formatMoney` callers compiling. `npm run check:fast` must pass after every commit.
- F2 can be built on the types with fixed sample data until B3 lands.
- **Release order:** B2 and F1 go live together. B2 alone makes the staff contact page throw.

## 11. Risks

1. **A missed cost field.** Test 2 searches for the number itself, not for known field names.
2. **Staff lose a job they do today.** Someone who enters bills must now become an admin, who also sees every report.
3. **Items added by staff have no cost**, so stock valuation shows them as "No cost set" until a bill is received or a manager types one.
4. **Locked out.** An only owner who forgets the password has no way back in the app. A second owner is the protection; the team page says so when there is only one: "Add a second owner, so you are never locked out."

## 12. Done means

The owner has answered section 0. Every test in sections 8 and 13.8 passes, the end-to-end tests three times in a row on the test branch. The security review finds no cost in any staff response. Then the Architect updates `PROJECT_BRIEF.md` (T12 state, D13 with the full rule, the archive open item) and `ARCHITECTURE.md` sections 3 and 6.

## 13. Delete company

### 13.1 Recommendation

**(b): hide at once, 30 days to undo, then erase.**

| | Undo a mistake | Protects against a rogue co-owner or a stolen session | Data really goes | Extra work |
|---|---|---|---|---|
| (a) Erase at once | — | — | ✓ | — |
| (b) Hide, 30 days, erase | ✓ | ✓ | ✓ | ✓ |

The extra work in (b) is a date column, a restore page and a daily job. The erase code is the same in both.

### 13.2 What people see

- **Where:** a "Delete company" card at the bottom of `/settings/company`, for owners only.
- **Everyone is signed out** at their next click, and nobody can sign in to work.
- **An owner who signs in** within 30 days lands on `/restore`. Any owner of the company may restore it, not only the one who deleted it.
- **An admin or staff member who signs in** with the right password reads: "This company was deleted. Ask its owner if this is a mistake." With a wrong password they get the usual message, so nothing leaks.
- **After a restore** everything is back as it was, with the same people and roles.
- **After the erase** the sign-ins are gone too. The emails can be used to sign up again.

### 13.3 The database

Deleting a `Company` row today fails for any company with records, for two reasons:
1. Stock, purchases, sales, payments, recipes and orders point at `Company` with `ON DELETE RESTRICT`. **These stay.** They protect against an accidental delete; the erase removes the rows in the right order instead.
2. A trigger refuses every delete on `StockMovement`. It needs one narrow exception, written in the database itself: lines may go only when their company was deleted more than 30 days ago.

One migration. It only adds, so the running app isn't affected. **It needs the owner's yes, like every schema change.**

```sql
ALTER TABLE "Company" ADD COLUMN "deletedAt" TIMESTAMP(3), ADD COLUMN "deletedById" TEXT;

-- Proof that an erase happened. No names, no link to other tables.
CREATE TABLE "CompanyWipe" (
  "companyId"   TEXT PRIMARY KEY,
  "deletedAt"   TIMESTAMP(3) NOT NULL,
  "deletedById" TEXT,
  "wipedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE OR REPLACE FUNCTION "stock_movement_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN   -- nested: OLD has no row on TRUNCATE
    IF EXISTS (SELECT 1 FROM "Company" WHERE id = OLD."companyId"
               AND "deletedAt" < (now() AT TIME ZONE 'UTC') - interval '30 days') THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'StockMovement is append-only: % is not allowed. Post a new line instead.', TG_OP;
END;
$$;
```

### 13.4 Contract

```ts
// CompanyProfile.can gains: delete: boolean   (owner)
deleteCompanyAction({ confirmName }):  { restoreUntil: string }   // ISO; also clears the cookie
getDeletedCompany():                   { name: string; deletedAt: string; restoreUntil: string } | null
restoreCompanyAction():                { done: true }
```

No call takes a company id; it always comes from the session.

| Code | When | Text |
|---|---|---|
| `FORBIDDEN` | not an owner, or the Moppo agent | Only an owner can delete the company. |
| `NAME_MISMATCH` | the typed name differs (outer spaces ignored, capitals count) | This doesn't match your company's name. |
| `NOT_FOUND` | restore after the erase | This company has been erased and can't be restored. |

### 13.5 How it works

- **Delete:** `authorize(ctx, "company.delete")`, in the `OWNER_ONLY` set. In one transaction: lock the company row, read the role again, compare the name, set `deletedAt` and `deletedById`, write the audit row.
- **Hidden means blocked in one place:** `getSession` returns nothing for a company with `deletedAt`, so every page and action refuses. `membershipOf` in `authorize.ts` gets the same condition, for calls that don't come through a session.
- **Restore:** `/restore` sits in the `(auth)` layout. `getDeletedCompany` reads the same cookie and answers only for an active OWNER of a deleted company. Login sets that cookie for an owner and goes to `/restore`; for others it sets none. `authorize` can't be used here, since it now refuses deleted companies, so restore makes this check itself. It clears both columns and writes an audit row.
- **Erase:** `wipeCompany(id)`, one transaction per company:
  1. Lock the `Company` row `FOR UPDATE`, only if `deletedAt` is over 30 days old. A restore at the same moment waits, or wins.
  2. Write the `CompanyWipe` row.
  3. Delete by `companyId`, in this order: PaymentAllocation, Payment, SaleLine, Sale, PurchaseLine, Purchase, ProductionOrderLine, ProductionOrder, RecipeLine, Recipe, StockBalance, StockMovement, Item.
  4. Delete the `User` rows whose only membership is in this company.
  5. Delete the `Company` row. The rest (contacts, item types, units, warehouses, custom fields, numbers, audit log, memberships) goes with it. A table someone forgot makes this step fail and undoes everything, so a half-erased company can't exist.
- **The daily job:** a Vercel cron entry in `vercel.json` calls `/api/cron/wipe` once a day. The route compares the `CRON_SECRET` header, refuses when the variable is missing, and takes no input: it finds the due companies itself. One failure is logged by company id and the next company still runs. It is the app's first API route. `CRON_SECRET` must be set in Vercel before release. Backend checks Vercel's current cron documentation for the plan's limits.

### 13.6 Audit and files

- **Audit log:** `DELETE` and `RESTORE` (new action name) on entity `Company`, with who did it. After a restore both stay in the log. The erase removes the log with the company; the `CompanyWipe` row is what remains.
- **Files:** Moppo stores none today. Report exports and printed invoices are made on request and live on the user's computer. When uploads arrive, their storage must join the erase.
- **Backups:** the database host keeps its own history for a while, so erased rows can still exist there until that runs out. The screen doesn't claim otherwise.

### 13.7 Screens

Desktop, light and dark, existing components.

1. **Card:** title "Delete company", text "Hides the company at once and erases it after 30 days.", red outline button "Delete company".
2. **Dialog:**

   > **Delete QA Lights?**
   > Everyone in your company is signed out now and can't use Moppo.
   > You have 30 days to undo this: sign in as an owner. After that, everything is erased for good: contacts, items, stock, purchases, production, invoices, payments, reports and all sign-ins.
   > Tax rules may require you to keep invoices and bills for years. Print or export what you need first. (link: Reports)
   >
   > Type **QA Lights** to confirm: [ ]
   > [Cancel] [Delete company]

   The red button works only when the name matches. The server checks it again.
3. **After deleting:** `/login` with "Company deleted. To undo, sign in as an owner by 23 January 2027." The address carries no company name.
4. **`/restore`:** "QA Lights was deleted on 24 December 2026. It will be erased after 23 January 2027.", with "Restore company" and "Sign out". Restoring opens the dashboard.

### 13.8 Tests

**Never on live.** Every test makes its own "QA" company on the test branch and deletes only that one. `test/db-env.ts` already refuses to start on the live database. No test, seed or script may contain a live company's id or name, or call the live site or its cron address. The live demo company is never a test subject; the live check after release is only that an owner sees the card, without pressing it.

Database:
1. Staff, admin and the agent are refused; a wrong name is refused; the owner succeeds.
2. After a delete, `getSession` returns nothing and a service call for each role is `FORBIDDEN`.
3. Restore: any owner can, an admin can't; every table's row count is the same as before.
4. Erase of a full company (a row in **every** table with a `companyId`, the list read from the Prisma schema so a new table can't be missed): no rows left, users gone, one `CompanyWipe` row. A second full company has the same counts as before.
5. Not erased at 29 days; erased at 31 (the test moves `deletedAt` back on its own company).
6. The trigger still refuses to delete stock lines of a live company and of one deleted 29 days ago, and still refuses update and truncate.
7. A user with a membership elsewhere survives. A freed email can sign up again.
8. Restore and erase at the same moment: one wins, and nothing is half done.
9. The cron route without the secret, or with a wrong one: 401 and nothing changes.

End to end, `e2e/delete-company.spec.ts`, with a company signed up inside the test, never the seeded one that other tests use:
1. The button stays off until the name matches; Cancel changes nothing.
2. Delete: the owner lands on `/login` with the message; a second person's open tab is signed out at the next click and can't sign in.
3. The owner signs in, sees `/restore`, restores, and finds the same item and contact.
4. An admin sees no card.

### 13.9 For the audit, and time

- The erase is the only code that removes issued invoices and stock lines. Check its `WHERE` clauses, the 30-day condition in both the code and the trigger, and that no request can name a company.
- Typing the name guards against accidents, not thieves. A stolen owner session can hide a company, but a real owner can undo it for 30 days.
- The foreign keys lead with `companyId`, so deleting contacts and items may scan other companies' rows. Fine at V1 size; test 4 reports its time.
- **Left out:** "erase now", emails, a full data export, an admin screen for deleted companies.
- **Agent time on top of the roles work:** Backend about 1 hour, Frontend about 30 minutes. The full check and the security review are extra.
