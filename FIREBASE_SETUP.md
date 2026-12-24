# Firebase Setup

The app uses Firebase Authentication (email and password) for sign-in and the Realtime Database REST API for data.

1. In the [Firebase Console](https://console.firebase.google.com/), create a project with a Web app and a Realtime Database.
2. Under Authentication, enable the Email/Password provider and add the users.
3. Under Authentication > Settings > Authorized domains, add the domain the app is hosted on.
4. Copy the Web app's config into `firebase-config.js`.
5. Publish the database rules (below).

## Database rules

`database.rules.json` enforces the CRM roles, so nobody can get around them by calling the database directly:

- Pending: can only read their own team record. Nobody except an admin can change a role.
- Technician: reads customers, company settings and their own tickets, and updates the work on those tickets
  up to Resolved. Cannot close a ticket or change a closed one.
- Sales: reads and edits leads, customers, products, quotations and invoices. Only leads can be deleted.
  Reads all tickets and updates their work, including closing them. Cannot see or change the team.
- Admin: everything.

If you change what a role may read, change `READS` in `js/crm-data.js` to match.
Publish the rules together with the app: an app version from before these rules cannot load data under
them, and technicians cannot load their jobs until they are published.

The app also refuses to send a request when nobody is signed in, but only the published rules stop
someone who calls the database URL directly.

Nothing deploys the rules automatically. To publish them, open Realtime Database > Rules in the
console, compare the live rules with this file, then paste and publish.

- Publishing replaces the rules of the whole database.
- Do not leave `.read` or `.write` set to `true` at the top level. In the Realtime Database a parent
  that allows access cannot be restricted by a child, so it would keep the CRM data public.
- `timetracker` belongs to a separate task board in the same database. Its tooling does not sign in,
  so it is left open here. Remove that entry when the CRM has its own database.
