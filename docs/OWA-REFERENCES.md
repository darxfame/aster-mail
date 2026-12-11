# Карта источников OWA

Перед доработкой операций Exchange сверьте запрос, ответ и их обработку во всех трёх проектах из [AGENTS.md](../AGENTS.md#required-owa-references). Ссылки под графом ведут на конкретные ревизии.

```mermaid
flowchart LR
    task[Операция Exchange] --> calendar[Календарь и приглашения]
    task --> availability[Занятость и пересечения]
    task --> mail[Почта и сеанс]
    calendar --> view[GetCalendarView]
    calendar --> details[GetCalendarEvent]
    calendar --> respond[RespondToCalendarEvent]
    availability --> view
    availability --> freebusy[GetUserAvailabilityInternal / GetUserAvailability]
    view --> widget[mac-owa-widget]
    view --> webmcp[outlook-web-mcp-server]
    view --> mailmcp[owa-mail-mcp]
    details --> widget
    details --> mailmcp
    respond --> widget
    respond --> mailmcp
    freebusy --> widget
    freebusy --> mailmcp
    mail --> webmcp
    mail --> mailmcp
    mail --> widget
```

| Что проверить | mac-owa-widget | outlook-web-mcp-server | owa-mail-mcp |
| --- | --- | --- | --- |
| Календарь | [Запросы и карточка события](https://github.com/ilyabazhenov/mac-owa-widget/blob/e5c96d283a7cac804ae5a4a2d518a8cd58553c25/OWAWidget/Providers/OWA/OWARequestPayloads.swift#L3) | [`GetCalendarView` и варианты вложенности](https://github.com/ma-nakaya/outlook-web-mcp-server/blob/aa41b131a2d35495914d47b65fe0f9b178fadbe3/src/outlook_web_mcp/service.py#L558), [`FreeBusyType`](https://github.com/ma-nakaya/outlook-web-mcp-server/blob/aa41b131a2d35495914d47b65fe0f9b178fadbe3/src/outlook_web_mcp/parsers.py#L188) | [`Body.Items`](https://github.com/mainpart/owa-mail-mcp/blob/c1fae8be4695263bba738b4a45144560b17d4e70/src/owa_mail_mcp/client.py#L941), [тест окна без пагинации](https://github.com/mainpart/owa-mail-mcp/blob/c1fae8be4695263bba738b4a45144560b17d4e70/tests/test_paging.py#L371) |
| Занятость | [`GetUserAvailabilityInternal`](https://github.com/ilyabazhenov/mac-owa-widget/blob/e5c96d283a7cac804ae5a4a2d518a8cd58553c25/OWAWidget/Providers/OWA/OWARequestPayloads.swift#L211), [сопоставление ответов с адресами](https://github.com/ilyabazhenov/mac-owa-widget/blob/e5c96d283a7cac804ae5a4a2d518a8cd58553c25/OWAWidget/Providers/OWA/OWAAvailabilityResponseParser.swift) | [Статус каждого события в календаре](https://github.com/ma-nakaya/outlook-web-mcp-server/blob/aa41b131a2d35495914d47b65fe0f9b178fadbe3/src/outlook_web_mcp/parsers.py#L188) | [`GetUserAvailability` и интервалы с абсолютным временем](https://github.com/mainpart/owa-mail-mcp/blob/c1fae8be4695263bba738b4a45144560b17d4e70/src/owa_mail_mcp/server.py#L1204) |
| Почта и сеанс | [Клиент OWA](https://github.com/ilyabazhenov/mac-owa-widget/blob/e5c96d283a7cac804ae5a4a2d518a8cd58553c25/OWAWidget/Providers/OWA/OWAClient.swift) | [Операции почты](https://github.com/ma-nakaya/outlook-web-mcp-server/blob/aa41b131a2d35495914d47b65fe0f9b178fadbe3/src/outlook_web_mcp/service.py), [исходники клиента](https://github.com/ma-nakaya/outlook-web-mcp-server/tree/aa41b131a2d35495914d47b65fe0f9b178fadbe3/src/outlook_web_mcp) | [Запросы OWA и NTLM](https://github.com/mainpart/owa-mail-mcp/blob/c1fae8be4695263bba738b4a45144560b17d4e70/src/owa_mail_mcp/client.py#L589) |
| Ответ на приглашение | [`RespondToCalendarEvent` в браузерном OWA](https://github.com/ilyabazhenov/mac-owa-widget/blob/e5c96d283a7cac804ae5a4a2d518a8cd58553c25/OWAWidget/Providers/OWA/OWAClient%2BRespond.swift) | Чтение списка событий | [`RespondToCalendarEvent` и `SendResponse`](https://github.com/mainpart/owa-mail-mcp/blob/c1fae8be4695263bba738b4a45144560b17d4e70/src/owa_mail_mcp/client.py#L1088) |
| Корпоративный справочник | [Формат поискового запроса](https://github.com/ilyabazhenov/mac-owa-widget/blob/e5c96d283a7cac804ae5a4a2d518a8cd58553c25/OWAWidget/Providers/OWA/OWARequestPayloads.swift#L116) | — | [`FindPeople`, `ResultSet` и `People`](https://github.com/mainpart/owa-mail-mcp/blob/c1fae8be4695263bba738b4a45144560b17d4e70/src/owa_mail_mcp/server.py#L1834) |

В Aster Mail запросы идут через [клиент OWA](../desktop/owa.cjs), поля событий нормализуются в [calendar-events.cjs](../desktop/calendar-events.cjs), пересечения вычисляются в [meeting-conflicts.js](../src/meeting-conflicts.js), а результат выводится в [meeting-ui.js](../src/meeting-ui.js). [Тесты пересечений](../test/meeting-conflicts.test.cjs) используют вымышленный ящик.
