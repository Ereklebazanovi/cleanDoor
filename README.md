# Clean Door

**A subscription concierge service for apartment buildings in Tbilisi.** Every evening a courier comes to the subscriber's door, picks up the household bag and leaves a photo confirmation. One Next.js codebase serves three roles: subscribers, couriers and the admin team.

**Live:** https://clean-door-three.vercel.app

## What it does

- **Waitlist by building.** Signing up costs nothing. A building opens for service only when enough neighbours have joined to make the route profitable, and the admin decides when (`forming` → `live`).
- **Subscriber portal** (`/portal`, `/account`): today's pickup status, history, pause and resume, card payments.
- **Courier app** (`/staff`): the day's route grouped by district and street, photo proof, reasons for a missed pickup. Mobile first, installable as a PWA.
- **Admin** (`/admin`): users, buildings and their opening, route density, leads, money, settings and an audit log of admin actions.
- **Payments.** Card payments through Flitt with signed callbacks. One function (`applyPayment`) credits a month however the money arrives, so pause credit and start dates stay consistent. Refunds and a payment ledger are included.
- **Notifications.** SMS reminders through a local SMS provider, with a dry-run mode, a daily cap and an allowlist so tests never text a real person.
- **Daily job.** A Vercel cron generates each morning's pickups.

## Tech

Next.js 16 (App Router), TypeScript (strict), Tailwind CSS v4, shadcn/ui, Firebase (Auth, Firestore, Storage, Admin SDK), Firestore security rules, Sentry, Vercel.

## Engineering notes

- **Tests** in `tests/` cover billing, payments, Flitt signature checks, Firestore security rules, access control, routing, SMS and the service worker.
- **Safe local runs.** `npm run dev:emu` runs the app against the Firebase emulators. The launcher forces every emulator and SMS setting together, so a local run can never reach production data or a real phone.
- **Role-based access** is enforced twice: in the UI by `users.role`, and in the database by Firestore security rules.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in your own Firebase project
npm run emulators            # terminal 1
npm run seed:emu             # terminal 2: demo data in the emulator
npm run dev:emu              # app on http://localhost:3003
```

## Author

Built by Erekle Bazanovi.
