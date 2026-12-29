# Design

## Context

The main window renderer in `src/modules-ui.js` mounts module views into slots rendered by `loadView()` in `src/app.js`: the `panel` card in module settings, the `meeting.create` card near the calendar, and the `day` card in the «Ваш день» screen. `desktop/modules.cjs` validated the `slot` against `panel`, `meeting.create` and `day`, and each catalog host feature had to be in `M.features`.

A view calls the broker bridge directly with a null command context, while commands and mounts created from the main window pass a context object. The `ui.openExternal` adapter in `desktop/main.cjs` required `context`, so Jira's day card and any other view got an error on click even though the native dialog was shown and confirmed.

## Goals / Non-Goals

**Goals**

- A module declares a `workspace` view; the host shows one left-menu tab per such view for enabled modules of the connected account, opens it in the workspace, and mounts the view there.
- `ui.openExternal` works from any mounted view without weakening its permission, origin, HTTPS, session or confirmation checks.
- The catalog host feature list includes `workspace.views` so older hosts do not receive a package they cannot mount.

**Non-Goals**

- Provider logic, Jira settings (including token owner) or URL building.
- Persisting the selected workspace tab across restarts.
- Any new permission or a fifth view slot.

## Decisions

### Manifest and host feature

`desktop/modules.cjs` adds `workspace` to the accepted view slots. A workspace view uses the same `id`, `title`, `file` and optional `height` fields with the existing defaults and limits. The `workspace.views` host feature is listed in `M.features` so catalog compatibility requires the host to know the slot.

### Renderer tab and fallback

`moduleWorkspaceViews()` collects workspace views from connected modules that are enabled and have no error, in module order, capped at four. `renderModuleTabs()` renders one `.view-tab` button per view before the settings dock button in `#view-switcher`, labelled with the view title, with active state and `aria-pressed` matching `state.view`. Clicking a tab clears the mail search and sets `state.view` to `module:<moduleId>:<viewId>`.

`loadView()` resolves that state through `activeModuleView()`; when no enabled module provides it, it resets the view to mail. Module views skip the mail placeholder loader and render the workspace slot markup; `src/meeting.css` stretches the slot to fill the workspace. The quick-create button is hidden and the search placeholder is generic while a module view is active. `renderSidebar()` re-runs `renderModuleTabs()` after re-attaching the dock so the tabs survive a sidebar re-render.

### External link without command context

The `ui.openExternal` adapter keeps the URL protocol, userinfo, length, approved-origin, account-session and live-window checks. The check that the call has a context is removed; the main window is still required for the native confirmation and is re-checked after the dialog. The permission check in `ModuleHost.receive` is unchanged.

## Risks / Trade-offs

- Any enabled module can add a workspace tab; the slot is visible for modules the user already installed and enabled, and tabs are ordered by module, not by provider preference.
- Older clients without `workspace.views` in their feature list do not show the package as compatible and keep the previous version.
- Owner matching in the Jira module compares exact case-insensitive values; a display name typed with a typo will not select the owner and the module falls back to sorting only by status.

## Verification Limits

- All checks run on macOS (Apple Silicon). Windows x64 shares the same code and cannot be verified natively here.
- No real Exchange mailbox or Jira site is used; tests use fictional payloads, injected transports and fake Electron objects.
