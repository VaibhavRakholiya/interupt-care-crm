# Firebase Setup

The app uses Firebase Authentication (email and password) for sign-in and the Realtime Database REST API for data.

1. In the [Firebase Console](https://console.firebase.google.com/), create a project with a Web app and a Realtime Database.
2. Under Authentication, enable the Email/Password provider and add the users.
3. Under Authentication > Settings > Authorized domains, add the domain the app is hosted on.
4. Copy the Web app's config into `firebase-config.js`.
5. Publish the database rules (below).

## Database rules

`database.rules.json` holds the rules this app needs. Nothing deploys it automatically: paste the
rules into Realtime Database > Rules in the console.

**Check before publishing:** publishing replaces the rules of the whole database. The current database
is shared with the task board under `timetracker`, whose external tooling reads and writes without
signing in, so rules that require sign-in there will lock that tooling out.
