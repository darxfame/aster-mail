# Черновики каналов распространения

В шаблонах WinGet и Homebrew замените поля в угловых скобках по финальным артефактам выбранного релиза. В WinGet проверьте локальный manifest и тихую установку. Для Homebrew создайте собственный GitHub-репозиторий с именем `homebrew-aster-mail`, скопируйте cask в `Casks/aster-mail.rb` и проверьте `brew tap <владелец>/aster-mail` и установку на чистой поддерживаемой системе.

## SignPath Foundation — черновик заявки

> Aster Mail is an actively maintained MIT-licensed Electron client for organizations that use Exchange OWA. The Windows x64 NSIS installer is built from a version tag in the public GitHub repository. The release page documents functionality, configuration and limitations. We would like to submit the existing Windows installer for open-source signing. We would provide the versioned release workflow, maintainer and signing-approval roles, a link to the project’s signing and privacy policies, and evidence for the final artifact’s provenance.

Перед подачей уточните роли сопровождающих и условия программы для полного состава установщика. [Условия SignPath](https://signpath.org/terms)

## Microsoft Store — справка для владельца

Понадобятся учётная запись Partner Center, пакет с установочными данными, контакт поддержки, описание, скриншоты на вымышленных данных и политика приватности. Для текущего EXE требуются доверенная подпись и проверенный тихий запуск. Бесплатная подпись Store доступна для маршрута MSIX, это отдельная адаптация упаковки и тестов запуска, обновления, нескольких экземпляров и доступа к профилю. [Требования Microsoft](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/choose-distribution-path)
