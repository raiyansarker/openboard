# OpenBoard authorization

Board sharing remains a UI preview. Adding a guest or turning on public viewing there grants no access.

**All members can read and edit boards and delete cards in their organization. Only admins and owners can delete boards and lists.**

Only the membership that posted a comment or reply can delete it, even if another person owns the organization. Older comments without a membership ID cannot be individually deleted. Rejoining with a new membership does not restore authorship. This rule applies to individual comments. Deleting a containing card, list or board still removes its contents. A board or card link grants no access. Assignment does not grant access or make a card private.

For a quick comparison in the app, open **Organization settings → Members** or **Invitations** and use **What can each role do?** The help table shows 13 selected actions. This document covers the full board command set and the account, organization and read operations used by OpenBoard.

## Who can do what

Roles belong to a membership. The same person can be an owner in one organization and a member in another. The UI calls the lowest role **Member**. In this table, **Yes** includes the restrictions in the last column.

| Operation                                       |  Member  |  Admin   |    Owner    | Rule or limit                                           |
| ----------------------------------------------- | :------: | :------: | :---------: | ------------------------------------------------------- |
| Browse the organization, its members and boards |   Yes    |   Yes    |     Yes     | Board content requires the active organization          |
| Create, edit and move board content             |   Yes    |   Yes    |     Yes     | See the command inventory below                         |
| Change board settings                           |   Yes    |   Yes    |     Yes     | No separate board manager                               |
| Delete boards and lists                         |    No    |   Yes    |     Yes     | Includes contained cards and discussions                |
| Delete cards                                    |   Yes    |   Yes    |     Yes     | Includes the entire discussion                          |
| Delete a comment or reply                       | Own only | Own only |  Own only   | Must match the stored membership ID                     |
| Review assignments and reassign work            |   Yes    |   Yes    |     Yes     | New assignee must belong to the board's organization    |
| Edit organization name, handle or logo          |    No    |   Yes    |     Yes     | `organization.update`                                   |
| Invite members or admins                        |    No    |   Yes    |     Yes     | `invitation.create`                                     |
| Manage pending invitations in the UI            |    No    |   Yes    |     Yes     | Revoke uses `invitation.cancel`                         |
| Promote or demote another member or admin       |    No    |   Yes    |     Yes     | `member.update` between member and admin                |
| Remove another member or admin                  |    No    |   Yes    |     Yes     | `member.delete`                                         |
| Grant ownership or manage another owner         |    No    |    No    |     Yes     | `member.grantOwnership` and Better Auth's target checks |
| Leave the organization                          |   Yes    |   Yes    | Conditional | The last owner must promote another owner first         |
| Delete the organization                         |    No    |    No    |     No      | Disabled in the server plugin configuration             |

The roster hides self-edit and self-removal controls. It loads all membership pages before computing the owner count. Better Auth enforces the last-owner rule on the server. Leaving is a separate action. The UI offers only member and admin invitations, then an owner can promote an existing member. Better Auth also permits an owner to invite an owner directly. Treat that distinction as an open product decision. UI restrictions alone do not define the server contract.

Invitation managers can copy an invitation link or open a draft in their email app. OpenBoard does not automatically send invitation emails. Better Auth filters owner invitations from the list shown to non-owners.

## Board operations

[permissions.ts](../src/domain/permissions.ts) defines **18 board actions**. All three roles can request these actions unless marked otherwise. Comment deletion also requires a target check. The first two actions use separate read and creation paths. The remaining 16 are the complete [command union](../src/domain/commands.ts) accepted by the existing-board write endpoint.

| Action               | What it permits                                                                                                                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `board.read`         | List and open boards, read related content, connect to live updates and replay                                                                                                                             |
| `board.create`       | Create a blank or Kanban board in the active organization                                                                                                                                                  |
| `board.rename`       | Change the board title                                                                                                                                                                                     |
| `board.design`       | Change pattern, tone or preset cover                                                                                                                                                                       |
| `board.cover`        | Upload or replace the board image                                                                                                                                                                          |
| `board.cover.remove` | Remove the uploaded board image                                                                                                                                                                            |
| `board.delete`       | Admins and owners only. Delete the board and its contents                                                                                                                                                  |
| `list.create`        | Create a list with title, color and icon                                                                                                                                                                   |
| `list.update`        | Change title, color or icon                                                                                                                                                                                |
| `list.move`          | Reorder lists within the board                                                                                                                                                                             |
| `list.delete`        | Admins and owners only. Delete the list and its cards                                                                                                                                                      |
| `card.create`        | Add a card, optionally with labels, due date, assignee or cover                                                                                                                                            |
| `card.update`        | Change title, description, labels, covers, due date, assignee, completion or checklist                                                                                                                     |
| `card.move`          | Reorder a card or move it between lists on the same board                                                                                                                                                  |
| `card.delete`        | Delete a card and its discussion                                                                                                                                                                           |
| `comment.create`     | Post a comment or reply, including photos                                                                                                                                                                  |
| `comment.delete`     | Delete only your own comment or reply. The server checks the stored membership ID against the current board membership. No name, role or missing ID confers authorship. Replies become standalone comments |
| `comment.react`      | Add, replace or remove the acting membership's own reaction                                                                                                                                                |

There is no command to edit a posted comment. Labels, checklists, assignment and completion have no independent grants. Changing completion from **My work** uses `card.update`. Uploads are attached to authorized commands. Copying a link, sorting, filtering and searching loaded data are local UI actions. See [HTTP and WebSocket API](api.md) for payloads and [mutate.ts](../src/db/mutate.ts) for resource checks and effects.

## Account, organization and read operations

These paths do not each have a dedicated `can()` action. Their checks live in Better Auth, server queries and resource lookups.

| Operation                                           | Who and where                                                                                                                                                    |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in, read session, edit name or photo, sign out | Google or GitHub sign-in. Profile changes apply to the signed-in account. See [auth.ts](../src/server/auth.ts) and [profile](../src/routes/settings.profile.tsx) |
| Create an organization                              | Signed-in users, including users in onboarding. The creator becomes an owner                                                                                     |
| Review, accept or decline an invitation             | The matching verified account. A pending invitation alone gives no board access. See [invitation route](../src/routes/invitations.$invitationId.tsx)             |
| List or switch organizations and look up a role     | Current memberships only. An active selection that no longer exists falls back to the earliest remaining membership                                              |
| Browse another team's board picker                  | A current membership in that team permits board IDs and titles. Opening content requires switching teams                                                         |
| Follow a shared link                                | A current member of another team can be offered a switch. The link does not change the session automatically                                                     |
| Read the roster                                     | Board membership scope includes names, emails and photos. The roster is fetched separately from board snapshots and presence                                     |
| Review work                                         | My work uses the signed-in membership. Team counts and open assignments are visible to the active team, including work needing reassignment after someone leaves |
| Read comments, covers and inline photos             | Requires access to the board and matching resource IDs. Cached images and browser revalidation still require a current access check                              |
| Join presence, receive events or reconnect          | The board room checks the session and membership on connection and rechecks participants when processing writes and presence updates                             |

The server functions are `loginOptions`, `accessState`, `organizationDirectory`, `boardDirectory`, `assignedCards`, `assignmentCounts`, `openAssignments`, `boardRoster`, `pickerBoards` and `boardSnapshot`. The organization directory includes board and member counts. The board directory includes previews.

For exact queries see [queries.ts](../src/server/queries.ts), [scope.ts](../src/server/scope.ts), [photos.ts](../src/server/photos.ts) and [board-room.ts](../src/server/board-room.ts). The [API](api.md) documents authentication errors and the active-organization precondition.

## Enforcement and caching

1. [The Worker](../src/server.ts) delegates auth routes to Better Auth. For board APIs it checks the session and membership. [The root route](../src/routes/__root.tsx) handles sign-in and onboarding redirects.
2. [The shared policy](../src/domain/permissions.ts) imports Better Auth's role grants. Both [the client plugin](../src/client/auth-client.ts) and [server plugin](../src/server/auth.ts) use them. Better Auth checks organization mutations. The roster uses `canManageMember` and `canLeave` for available controls.
3. [The board API](../src/server/api.ts) checks board creation and scopes existing-board requests. The board room resolves the session's current membership and checks `can(role, command.type)` before writing. The database layer checks the referenced lists, cards, comments and assignees. For comment deletion, the role check alone is insufficient. The server reads the target on the specified card and calls `ownsComment` before the write batch. A denied command creates no revision, replay entry or change broadcast.
4. The sidebar and top bar use server-rendered navigation data. The server reuses access results within one request. A board refreshes route permissions on reconnect or when the room observes a changed role or membership during activity. Idle views may still show old controls until then. Every write checks current server authorization. See [architecture](architecture.md) for photo caching and replay.

## Future policy decisions

Record approved changes here before changing grants.

| Open question                                                                       | Current gap or implementation consequence                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Should a board support private access, guests, viewers, commenters or managers?     | No board-specific membership or visibility model exists. Check directories, counts, picker, shared links, assignments, roster, photos and live replay as well as writes. The current workspace gate assumes every valid member has `board.read` |
| Should completing, assigning or editing a checklist require different permissions?  | These fields share `card.update`. Check every field in a mixed patch if permissions diverge                                                                                                                                                     |
| Should owner invitations and self-service role changes be restricted beyond the UI? | Compare Better Auth's installed server rules with the roster and invitation controls. Decide which restrictions must be enforced server-side                                                                                                    |
| Should open tabs update immediately after access changes?                           | There is no dedicated role-change notification that clears all mounted views immediately. Define expected behavior for removal, demotion and organization switching                                                                             |

### Checklist for future permission changes

- [ ] Stay on the current branch. Read [AGENTS.md](../AGENTS.md), check the working tree and coordinate overlapping edits. Preserve existing changes.
- [ ] Write down the approved actor, target, organization, action and expected result. Identify whether a role check is sufficient or resource data is required.
- [ ] Update server enforcement and the shared policy together. Keep query scoping and current membership checks. A new command needs an explicit grant entry.
- [ ] Update every affected UI entry point, including shortcuts, My work and settings. Keep [RoleHelp](../src/components/organization-people.tsx), this inventory and the [user guide](using-openboard.md) consistent.
- [ ] Verify allowed and denied paths for each role, another organization, a removed member and a signed-out user. Include stale tabs, cached photos, live reconnects and the last owner. Check denied writes leave data and revisions unchanged.
- [ ] Review [access](../tests/e2e/access.spec.ts), [account](../tests/e2e/account.spec.ts), [organizations](../tests/e2e/organizations.spec.ts) and [Worker](../tests/e2e/worker.spec.ts) coverage. Follow the current user's verification instructions and [development guide](development.md). Report what actually ran and any gaps.

See [policy tests](../tests/permissions.test.ts) and [authorization scenarios](../tests/e2e/authorization.spec.ts) for executable examples. These rules use the existing membership and comment IDs without a database migration.
