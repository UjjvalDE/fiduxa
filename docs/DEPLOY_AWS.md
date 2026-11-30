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
Nightly MongoDB backup at 03:15 UTC (`/etc/cron.d/fiduxa-backup` →
`deploy/hetzner/backup.sh`, log `/var/log/fiduxa-backup.log`). Archives are kept
14 days in `/opt/fiduxa/deploy/hetzner/backups/fiduxa_test_<date>_<time>.gz`.

**They live on the same disk as the database.** Copy them off the server
(e.g. to a private R2 bucket or enable EBS snapshots with AWS Data Lifecycle
Manager), otherwise losing the instance or its volume loses every backup too.

### Restore test (safe – restores into a separate database, then drops it)
```bash
cd /opt/fiduxa/deploy/hetzner
F=fiduxa_test_YYYY-MM-DD_HHMM.gz
docker compose --env-file .env exec -T mongo mongorestore --archive=/backups/$F --gzip \
  --nsInclude='fiduxa_test.*' --nsFrom='fiduxa_test.*' --nsTo='fiduxa_restoretest.*'
docker compose --env-file .env exec -T mongo mongosh --quiet fiduxa_restoretest \
  --eval 'db.getCollectionNames().forEach(c => print(c, db[c].countDocuments()))'
docker compose --env-file .env exec -T mongo mongosh --quiet fiduxa_restoretest --eval 'db.dropDatabase()'
```
Tested 30 Nov 2026: 25 collections incl. 404,355 addresses restored in ~8 s.

### Real restore (data loss since the backup!)
Stop writers first (`docker compose ... stop api worker`), then
`mongorestore --archive=/backups/$F --gzip --drop --nsInclude='fiduxa_test.*'`,
then start api + worker again. Indexes are recreated from the archive.

## Disk space
The 20 GB root disk holds Docker images, build cache and MongoDB. `deploy.sh`
prunes old images and build cache older than 3 days. Check with
`df -h /` and `docker system df`.

## Uptime alerts
`deploy/hetzner/healthcheck.sh` (alerts via `ALERT_WEBHOOK_URL` / `ALERT_EMAIL`
in `deploy/hetzner/.env`) is meant to run from cron every 5 minutes:
`*/5 * * * * root /opt/fiduxa/deploy/hetzner/healthcheck.sh >> /var/log/fiduxa-healthcheck.log 2>&1`
in `/etc/cron.d/fiduxa-healthcheck`. Not installed on the AWS server yet
(30 Nov 2026) – install it, or use an external monitor on `https://fiduxa-cleaning.com/ready`.
