# Attachment Handling

## Purpose

Defines how Aster Mail previews, saves and opens attachments safely, validates raster images, and cleans temporary copies.

## Requirements

### Requirement: Validated raster image preview

The client SHALL inspect raster headers (PNG, JPEG, GIF, WebP) before decoding, SHALL reject images exceeding 8192 pixels per side or 16 million pixels, SHALL reject animated images for safe preview, and SHALL bound decoded memory.

#### Scenario: Oversized image is rejected

- **WHEN** an image's dimensions exceed the pixel or side limits
- **THEN** the preview is refused with a limit error before decoding

#### Scenario: Animated image is not auto-previewed

- **WHEN** an image contains multiple frames or animation chunks
- **THEN** the automatic preview refuses it with an animated-image message

#### Scenario: Fake MIME type is detected from content

- **WHEN** a file claims an image type but its bytes are not a valid raster of that type
- **THEN** the validation fails

### Requirement: Explicit system-app open with bounded temporary copies

Opening an attachment in a system application SHALL require an explicit user action, SHALL write the bytes to a private temporary copy first, SHALL allow only non-active file types (active types such as executables and scripts can only be saved with Save As), SHALL check that the account session is still active before every step, and SHALL NOT launch after account retirement.

#### Scenario: Active file type can only be saved

- **WHEN** the user tries to open an executable or script attachment
- **THEN** opening is refused and the user is offered Save As instead

#### Scenario: Temporary copy limits

- **WHEN** temporary copies would exceed 20 files or 100 MiB
- **THEN** opening is refused and the user is told to close files or log out to clean up

#### Scenario: Account retires during open

- **WHEN** the account is retired or the app quits while a copy is being prepared
- **THEN** the open does not proceed and the temporary directory is removed

#### Scenario: Locked copies retried at next cleanup

- **WHEN** a temporary copy is locked by an external application at cleanup time
- **THEN** cleanup reports an error and retries at the next cleanup cycle, logout, quit or startup

### Requirement: Save As writes with trust marking

"Save As" SHALL require a destination chosen by the user, SHALL write the file with owner-only permissions and SHALL mark the file with a Windows `Zone.Identifier` (`ZoneId=3`) before writing payload bytes on Windows.

#### Scenario: Windows untrusted mark precedes content

- **WHEN** an attachment is saved on Windows
- **THEN** the untrusted mark is written and verified before payload bytes are written

### Requirement: Bounded PDF preview in an isolated session

PDF preview, when offered, SHALL validate the PDF signature and end marker, SHALL serve bytes only to a single preload-free, memory-only isolated session with navigation, downloads, permissions and external network denied, SHALL cap simultaneous previews at two, and SHALL keep bytes in memory without disk persistence.

#### Scenario: Invalid PDF is rejected

- **WHEN** the bytes do not start with a PDF signature and end with an end marker
- **THEN** the preview window is not opened

#### Scenario: PDF preview blocks external requests

- **WHEN** the PDF tries to load any resource other than its own document URL
- **THEN** the request is cancelled by the isolated session
