## ADDED Requirements

### Requirement: Compose dialog sizing, recipient disclosure and persisted expand state

The compose dialog SHALL open compact by default, collapse Cc and Bcc behind the existing recipient disclosure toggles unless they already contain addresses, auto-expand in short or high-scale windows, and persist the user's expand toggle choice in account-local preferences through the existing account-local store.

#### Scenario: Compose opens compact with Cc and Bcc collapsed

- **WHEN** the user opens a new message without Cc or Bcc addresses
- **THEN** the dialog is at most 680 px high and 860 px wide, the Cc and Bcc fields are hidden behind «Показать копию» / «Показать скрытую копию» toggles, and the hidden original inputs remain in the form so their values are submitted when added

#### Scenario: Existing Cc or Bcc addresses stay visible

- **WHEN** compose opens from reply-all, forward, a draft or a restored snapshot with Cc or Bcc addresses
- **THEN** those recipient fields are shown with their addresses and the toggles report `aria-expanded="true"`

#### Scenario: Expand toggle is remembered per account

- **WHEN** the user toggles «Развернуть окно» to expanded and opens compose again in the same account
- **THEN** the dialog reopens expanded, and the preference is saved through the account-local preference store rather than `localStorage` or Exchange

#### Scenario: Short window or high scale expands automatically

- **WHEN** the compose dialog opens in a window shorter than 700 px or at interface scale 150% or higher
- **THEN** it expands to fill the available working area without changing the saved preference

#### Scenario: Detached compose window stays full-window

- **WHEN** compose is detached into its own window
- **THEN** the dialog fills the native window, the expand toggle and its persistence do not apply to that window, and send ordering and the no-retry policy for uncertain sends are unchanged

### Requirement: Plain-text sent body keeps its spacing after server re-indentation

The client SHALL serialize the plain-text editor body so every space run, tab and line break the user typed is preserved in the sent HTML, SHALL wrap the body in a normal-white-space container so server re-indentation between tags does not add visible spaces or breaks, and SHALL keep rich-text formatting serialization unchanged.

#### Scenario: Repeated spaces inside a plain line survive sending

- **WHEN** the user writes two or more consecutive spaces or a leading/trailing space in a plain-text line and sends the message
- **THEN** the outgoing body HTML keeps those spaces inside a pre-wrap span and the sent message shows the same spacing in sent items and OWA

#### Scenario: Server re-indents outgoing tags

- **WHEN** Exchange re-indents the sent body HTML between block tags
- **THEN** the outer normal-white-space wrapper prevents the added indentation from rendering as visible spaces or extra line breaks

#### Scenario: Rich formatting is not altered

- **WHEN** the body contains formatted rich text from the allowlisted toolbar
- **THEN** the sent HTML keeps its existing formatting and no extra whitespace wrappers are introduced for ordinary single-space text
