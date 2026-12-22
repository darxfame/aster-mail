## ADDED Requirements

### Requirement: Compose dialog rendering stays opaque while scrolling and changing focus

The compose dialog and detached compose window SHALL render their dialog surface and header as opaque theme surfaces with no blurred backdrop, in light and dark themes and at every transparency preference, so scrolling the fields and moving focus to the signature preview or footer do not recomposite translucent layers. Inline compose SHALL keep its existing dialog dimensions and the backdrop SHALL keep its existing dim colour.

#### Scenario: Inline compose opens opaque without a blurred backdrop

- **WHEN** the user opens a new message in the main window in light or dark theme
- **THEN** the dialog background equals the opaque `--surface` token, its `::backdrop` has `backdrop-filter: none`, and the modal header uses the opaque `--surface2` colour with no gradient image

#### Scenario: Scrolling compose fields keeps the dialog surface and position stable

- **WHEN** the user scrolls the compose fields down and then back up with a long message body and signature preview
- **THEN** the fields scroll with the dialog open, and the dialog bounds, opaque surface, header colour, scroll position and signature preview height remain unchanged apart from the intended scrolling

#### Scenario: Clicking outside the editor onto the signature preview or footer keeps compose stable

- **WHEN** the user clicks the signature preview inside the compose message or the footer below the fields
- **THEN** focus moves as before without closing the dialog, and the dialog bounds, opaque surface, header, scroll position and signature preview height remain unchanged

#### Scenario: Detached compose window uses the same opaque rendering

- **WHEN** the compose is detached into its own window and the user scrolls or clicks the signature preview and footer there
- **THEN** the dialog fills the native window with the opaque `--surface` background, no blurred backdrop and the flat opaque header, and behaves like inline compose in light and dark themes

#### Scenario: Reduced transparency and non-compose dialogs keep their contracts

- **WHEN** the system prefers reduced transparency or the user opens a non-compose dialog
- **THEN** compose stays opaque without a blurred backdrop at every transparency preference, while other dialogs keep the shared translucent glass backdrop and surface
