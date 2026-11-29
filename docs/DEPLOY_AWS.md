# Deploying fiduxa-cleaning.com (AWS)

Production runs on one AWS EC2 server (eu-north-1, 16.171.30.173) with Docker:
Caddy (HTTPS) → Next.js website + Express API + background worker + MongoDB.

## Automatic deploy
Every push to `main` runs **CI** (lint, typecheck, unit + end-to-end tests).
Only when CI is green, **Deploy production (AWS)** runs:
1. copies the tested commit to `/opt/fiduxa` with rsync (never `.env` files or keys),
2. runs `deploy/aws/deploy.sh` (rebuild containers, wait for `/ready`),
3. checks `https://fiduxa-cleaning.com/ready`.

Manual run: GitHub → Actions → "Deploy production (AWS)" → Run workflow.

## Server access
- `deploy` user: used only by GitHub Actions. May run `sudo rsync` and
  `sudo bash /opt/fiduxa/deploy/aws/deploy.sh`, nothing else.
- `ec2-user`: admin access with the owner's AWS key (never in the repository).

## Secrets (GitHub → Settings → Secrets and variables → Actions)
`AWS_DEPLOY_HOST`, `AWS_DEPLOY_USER`, `AWS_DEPLOY_KEY`, `AWS_KNOWN_HOSTS`.
Server configuration lives only on the server: `/opt/fiduxa/server/.env`
and `/opt/fiduxa/deploy/hetzner/.env` (domain, mail, PayPal, storage).

## Backups
Nightly MongoDB backup at 03:15 (`/etc/cron.d/fiduxa-backup`).
