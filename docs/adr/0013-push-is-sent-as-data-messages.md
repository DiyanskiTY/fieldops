# 13. Push is sent as data messages

Status: accepted, 2026-12-08

## Context

FCM has two kinds of message. A notification message is drawn by the phone itself while the app is in the background, without running any of the app's code; a data message always reaches the app (`onMessageReceived`), which decides what to show. The API sent notification messages. That had three problems:

- The phone drew each one as a new notification, so "New job", "Job changed" and "Job cancelled" for one job stacked up, beside the app's own notification for the same news from a live update (ADR 11).
- During a shift the app stays live in the background (ADR 12): every job change would ring twice, once from push and once from the socket, and the app could not stop the phone's copy.
- A phone signed out while offline stays registered at the API (the unregister could not reach it), and its tray would still show the last technician's job news.

## Decision

- The API sends **data only**: `type` and `jobId` (as before), `title` and `body`, and `userId`, the technician it is meant for (`api/src/modules/push/push-sender.ts`). Android priority is high, so it arrives at once.
- The app shows every message itself (`IncomingPush`, through `JobNotifications`): one notification per job, and the same title and text already showing are not posted again, whether the message came by push or by live update. It shows nothing when nobody is signed in, or when `userId` is not the technician signed in.
- The app's test checks that it reads the keys `push-sender.ts` sends (ADR 10).

## Consequences

- One notification per job, its latest news, with the app open, in the background or closed.
- A phone signed out offline shows nothing of the technician's; the API forgets its token when another user signs in on it, or when FCM reports it gone.
- An app process killed by the phone still gets the message: FCM starts the app for a data message, and the app reads the session before deciding (`Session.awaitLoaded`). It shows the notification before `onMessageReceived` returns (FCM keeps the phone awake only that long); loading the jobs follows, best effort.
