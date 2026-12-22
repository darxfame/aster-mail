## ADDED Requirements

### Requirement: Release signing keys stay outside the checkout

Release signing keys SHALL be stored outside the repository checkout, the repository ignore rules SHALL exclude the release keys file, and no file from the release keys location SHALL be bundled into a packaged build.

#### Scenario: Release keys file is ignored by git

- **WHEN** the repository is checked for the release keys file name
- **THEN** the committed `.gitignore` rule excludes it and the file is not tracked

#### Scenario: Release keys are never bundled

- **WHEN** a macOS or Windows package is built
- **THEN** the packaged resources contain no release keys file from the checkout or the developer key store
