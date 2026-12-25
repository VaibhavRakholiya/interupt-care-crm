# Interrupt Care CRM

A CRM built with plain HTML, CSS and JavaScript. No framework and no build step.

## Features

- Command Center: sales, outstanding payments, open tickets, low stock and renewals
- Leads pipeline, products and stock
- Customers with their contact persons, installed UPS units and UPS components
- Quotations and GST invoices, with printing and payment tracking
- Service tickets, warranty and AMC contracts
- Team roles (admin, sales, technician) and company settings

The first person to sign in becomes the admin. Everyone after that waits until an admin gives them a role.

## Run

```
python3 -m http.server 8777
```

Then open http://localhost:8777. Sign-in and data storage need Firebase: see [FIREBASE_SETUP.md](./FIREBASE_SETUP.md).

## Test

```
npm test
```

## Files

| File | Purpose |
|---|---|
| `index.html`, `login.html` | App shell and sign-in page |
| `styles.css` | All styling |
| `js/crm-data.js` | Records, business rules and database access |
| `js/crm.js` | CRM screens |
| `js/ui.js` | Toasts, dialogs, command palette, theme |
| `js/router.js` | Hash routing |
| `firebase-config.js` | Firebase project settings |
| `firebase-rest-integration.js` | Database URL and signed requests |
| `database.rules.json` | Realtime Database security rules |
