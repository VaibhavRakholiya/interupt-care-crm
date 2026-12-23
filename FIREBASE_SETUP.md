# Firebase Setup

The app uses Firebase Authentication (email and password) for sign-in and the Realtime Database REST API for data.

1. In the [Firebase Console](https://console.firebase.google.com/), create a project with a Web app and a Realtime Database.
2. Under Authentication, enable the Email/Password provider and add the users.
3. Under Authentication > Settings > Authorized domains, add the domain the app is hosted on.
4. Copy the Web app's config into `firebase-config.js`.
5. Publish the database rules (below).

## Database rules

`database.rules.json` requires a signed-in user for every read and write under `interrupt-care-crm`.
The app also refuses to send a request when nobody is signed in, but only the published rules stop
someone who calls the database URL directly.

Nothing deploys the rules automatically. To publish them, open Realtime Database > Rules in the
console, compare the live rules with this file, then paste and publish.

- Publishing replaces the rules of the whole database.
- Do not leave `.read` or `.write` set to `true` at the top level. In the Realtime Database a parent
  that allows access cannot be restricted by a child, so it would keep the CRM data public.
- `timetracker` belongs to a separate task board in the same database. Its tooling does not sign in,
  so it is left open here. Remove that entry when the CRM has its own database.
