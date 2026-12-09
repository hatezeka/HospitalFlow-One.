# Screen-operation mapping

The authenticated entry is /communication. Notification detail and contextual thread detail are parameterized children. Details require a reference established inside the active context. The [canonical inventory](OPERATION_INVENTORY.json) gives the exact methods, paths, permissions, media and idempotency flags. All 25 operations are exercised in the Communication client scenarios.

| Operation | Functional owner |
| --- | --- |
| acknowledgeNotification | Notification detail |
| addContextualCommunicationParticipant | Contextual thread detail |
| archiveNotification | Notification detail |
| confirmContextualMessageReceipt | Contextual thread detail |
| countUnreadNotifications | Authenticated stack and unread shortcut |
| createContextualCommunicationThread | Authorized request conversation entry |
| listContextualCommunicationMessages | Contextual thread detail |
| listMyNotificationEndpoints | Membership delivery endpoints |
| listNotificationCategories | Communication inbox and history |
| listNotificationHistory | Communication inbox and history |
| listNotificationInbox | Communication inbox and history |
| listNotificationPreferences | Membership preferences |
| markNotificationRead | Notification detail |
| readCommunicationOperationalAudit | Operational oversight |
| readContextualCommunicationThread | Contextual thread detail |
| readMyNotificationEndpoint | Membership delivery endpoints |
| readNotificationRealtimeMetrics | Operational oversight |
| readPersonalNotification | Notification detail |
| registerNotificationEndpoint | Membership delivery endpoints |
| removeContextualCommunicationParticipant | Contextual thread detail |
| revokeNotificationEndpoint | Membership delivery endpoints |
| sendContextualCommunicationMessage | Contextual thread detail |
| setNotificationPreference | Membership preferences |
| streamNotificationInvalidations | Authenticated stack and unread shortcut |
| traceOwnCommunicationNotification | Notification detail |
