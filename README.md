# Fiduxa – home cleaning in Berlin

**Live website: [fiduxa-cleaning.com](https://fiduxa-cleaning.com)**

Customers book a cleaning online and pay with PayPal; cleaners pick up jobs in
their own panel; the office manages everything in the admin panel. The site is
available in German, English and Polish.

| Part | Where |
|---|---|
| Website (Next.js) | `app/`, `componets/`, `lib/` |
| API, jobs, emails (Express + MongoDB) | `server/` |
| Hosting (AWS, Docker, Caddy) | `deploy/aws/`, see [docs/DEPLOY_AWS.md](docs/DEPLOY_AWS.md) |

## Run locally

```bash
npm install && npm run dev              # website on http://localhost:3000
cd server && npm install && npm run dev # API on http://localhost:3100
```

The API needs `server/.env` (see `server/.env.example`). Never commit `.env` files.

## Tests

```bash
npx eslint app lib componets hooks --max-warnings=0 && npx tsc --noEmit -p .
cd server && npm test && npm run test:e2e
```

Every push to `main` runs these checks on GitHub; when they pass, the site is
deployed to AWS automatically.
