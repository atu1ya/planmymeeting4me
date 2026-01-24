# PlanMyMeeting4Me

PlanMyMeeting4Me is a lightweight When2Meet-style scheduler. It preserves the original grid-based simplicity while adding account logins, guest access, and calendar subscription support so people can see their own busy times before sharing availability.

## Features

- **Create and join meetings** using a short code.
- **Sign up / sign in** to keep multiple meetings in your browser.
- **Guest mode** so anyone can contribute availability without an account.
- **Calendar subscriptions** with public ICS links to pre-fill busy slots (busy event titles remain private to you).
- **Drag-and-click availability grid** with instant participant counts.

## Run locally

This project is static HTML, CSS, and JavaScript. You can open the `index.html` file directly, or serve it with a small web server:

```bash
python3 -m http.server
```

Then visit `http://localhost:8000`.

## Notes

- Calendar imports rely on the linked calendar allowing cross-origin requests. If a provider blocks CORS, use a public calendar link or a proxy.
- Data is stored in `localStorage` for this demo build. A production-ready version would use a backend database.
