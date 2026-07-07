# ONES Open Platform 1.0 Capability Map

## Capability Families

Recommended current families in the official docs:

- Slots.
- OpenAPI.
- Events.
- Feature extensions.

Still usable but no new abilities are added in newer ONES versions:

- Basic abilities.
- Business abilities.
- Flow middlewares.

## Selection Rules

Choose by desired behavior:

- Add a UI page, button, card, tab, menu, banner, modal, or replace/hide UI content: use Slots.
- Need context from the slot location: use slot context props through `@ones-op/sdk` and global data from `@ones-op/store`.
- Need frontend-to-backend plugin communication: register plugin APIs with `apis` and call via `OPFetch`.
- Need ONES standard object CRUD/query: use OpenAPI or plugin OpenAPI access through `@ones-op/fetch`.
- Need react to ONES system changes: subscribe to Events.
- Need plugin-owned persistent business data: use entity storage.
- Need plugin-owned files or media: use object storage.
- Need custom permissions, account sync/login, notice interception/sending, project/wiki/testcase customization: search basic/business ability pages.
- Need a form control, manhour validation, or MFA style runtime extension: use feature extensions.
- Need pre/post flow behavior in the old workflow model: use flow middlewares only after checking docs and current ONES version.

## High-Risk Boundaries

- Open Platform 1.0 `.opk` plugins are not Open Platform 2.0 `.opkx` apps.
- Do not use `ones build`, `opkx.json`, `.ones/ones-app-specs`, Hosted API, Extensions, or Web SDK for 1.0 unless the user is explicitly migrating to 2.0.
- Plugin type and authorization policy cannot be changed after installation.
- Event processing must be idempotent. Duplicate delivery can happen under network fluctuation.
- Backend globals are unreliable because node-host can restart.
- Lifecycle hooks should be short-running.
- Plugin API payloads must be below 16 MB.
- `config/local.yaml` and `config/ci-deploy.yaml` can contain credentials; avoid committing secrets.
- OpenAPI scope changes do not update already issued tokens. Re-authorize or refresh through the documented flow.

## OpenAPI Summary

OpenAPI docs apply to ONES REST API v2.0 and are called by:

```text
Authorization: Bearer <ACCESS_TOKEN>
https://your-domain/openapi/v2/...
```

Credential types:

- Personal credential: OAuth2 authorization by any ONES user; token represents that user.
- Organization credential: authorized by super/admin roles; token represents a virtual admin with selected scopes.

Credential management locations:

- Single-team organization: `配置中心 > 团队配置 > 凭据管理`.
- Multi-team organization: `组织配置 > 组织管理 > 凭据管理`.

Common scopes include:

- `read:project:issue`, `write:project:issue`
- `read:project:project`, `write:project:project`
- `read:project:issueType`, `read:project:issueStatus`, `read:project:issueField`
- `read:project:issue-attachment`, `write:project:issue-attachment`
- `read:project:issue-comment`, `write:project:issue-comment`
- `read:account:user`, `write:account:user`
- `read:account:department`, `read:account:department-member`
- `read:wiki:space`, `read:wiki:page`, `write:wiki:page`
- `read:system:info`

For exact endpoints, load `openapi-index.md` and inspect the endpoint page.

## Event Summary

Event payload fields:

- `eventID`
- `eventType`
- `timestamp`
- `eventContext`
- `eventSubscriber`
- `eventData`

Event context fields:

- `triggerUserID`
- `teamID`
- `organizationID`

Main event families from the crawl:

- Project: issue, project, project member, project role, sprint, sprint stage, sprint field, project field, milestone.
- Setting: department, issue field, issue layout, project field.
- Wiki: page changes.

For exact `eventType` values and payloads, load `events-index.md` and inspect the event page.

## Slot Summary

Slot types:

- Navigation system slots: add, hide, or replace entries/pages in navigation and configuration areas.
- Global slots: system-wide or non-module UI such as banner, modal, progress manager.
- Module slots: UI inside product areas such as project, test case, wiki, dashboards, members, issue details.

All slots generally provide:

- Global data such as plugin, organization, team, and user info.
- Context data depending on the slot position.

Common hooks:

- `usePluginInfo`
- `useOrganizationInfo`
- `useTeamInfo`
- `useUserInfo`
- `useProps('<slot-type>')`

For exact `moduleType`, context data, and config, load `slots-index.md` and inspect the slot page.

## Basic And Business Ability Highlights

Basic abilities include:

- Account/login/notification related plugin categories.
- Custom config and ability config.
- Custom permission points.
- Side menu, full screen, progress manager.
- ONES interface access/registration/interception/subscription/mutation.
- Plugin OpenAPI access.
- Plugin logs, SDK error handling, super admin, timer.
- Entity/object/file/database storage pages.
- Independent hosting service scenarios.

Business abilities include:

- Account synchronization with third-party systems.
- DevOps custom code repository integration.
- Project custom cards, custom components, custom fields, item behavior interception, issue tabs/actions, third-party import, attachment upload, member field filtering.
- TestCase custom report components.
- Wiki page types, editor services/modules, WIZ editor JSON, macros, selection action.

Feature extensions include:

- Form custom controls.
- Manhour validators.
- MFA verification.

Flow middlewares include:

- Frontend actions.
- Frontend/backend middleware pages.

Use `capability-index.md` to locate exact pages.
