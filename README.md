# Good Things Giveaway Demo

A clearly labeled, single-server giveaway demonstration. The public page asks for a participant's name and email, then requests device location through the browser's permission prompt. Coordinates are included with the signup only if permission is granted. It never asks for an email password or implies a real prize or Google/Gmail sponsorship.

## Requirements

- Node.js 22.5 or newer (Node 24 recommended)
- No third-party packages are required

## Set the admin password and run

From this project folder:

```sh
npm run setup
npm start
```

Setup asks you to choose and confirm an admin password of at least 14 characters. It stores only a scrypt password hash, plus random encryption/session keys, in `.env`. The password itself is not written to disk. Keep `.env` private and backed up securely; losing `DATA_KEY` makes existing encrypted entries unreadable. Do not commit `.env` or the `data/` folder.

Open [http://localhost:3000](http://localhost:3000). The admin page is at [http://localhost:3000/admin](http://localhost:3000/admin). Use the password chosen during setup. There is no built-in or default password.

## Deploy through the websites (no terminal)

1. Create a private GitHub repository and use GitHub Desktop's **Add an Existing Repository** to publish this project folder. Never include `.env` or `data/` (both are ignored by `.gitignore`).
2. In Railway, choose **New Project → GitHub Repo**, connect GitHub, and select the repository. Railway builds and deploys automatically from the repo.
3. In the Railway service's **Settings**, add a persistent volume mounted at `/data`. The app automatically uses Railway's volume mount path to keep its encrypted entries and first-run admin setup across deployments.
4. In **Variables**, add `SETUP_KEY` with a unique secret value (at least 32 random characters, created in a password manager), plus `NODE_ENV` set to `production`. Apply the changes and wait for the service to redeploy.
5. In the service's **Settings → Networking**, generate a public domain. Open `https://your-domain.up.railway.app/setup`, enter the setup key, and choose an admin password of at least 14 characters. The server stores a scrypt hash and random keys in the persistent volume; it does not save the password. Setup can only succeed once.
6. Open `/admin` on that domain to manage entries. You can remove `SETUP_KEY` from Railway Variables after setup; leave `NODE_ENV=production` in place.

Keep the GitHub repository private if you prefer. The Railway dashboard can deploy private repositories after you authorize its GitHub access. Railway's deployment guide covers connecting a GitHub repository, and its volume guide explains persistent mount paths: [Deploy from GitHub](https://docs.railway.com/services#deploying-from-a-github-repo), [Railway Volumes](https://docs.railway.com/volumes).

To change the admin password, stop the server, securely back up or remove `.env`, then run setup again. Re-running setup creates a new data encryption key, so preserve the old key if you need access to existing submissions.

## What the demo does

- Clearly describes the collected information and validates signup fields on the server. Browser location permission is requested automatically; coordinates are included only when permission is granted.
- Limits signups to 5 requests per IP per 15 minutes and admin logins to 8 per IP per 15 minutes.
- Rejects duplicate email addresses.
- Encrypts the complete submission store with AES-256-GCM. Submissions are saved in `data/submissions.enc`.
- Uses an HttpOnly, SameSite=Strict admin session cookie with an eight-hour expiry and a password-derived scrypt hash.
- Provides protected search, CSV export, and permanent deletion in the admin dashboard.
- Uses generic demo terms and an explicit demo label. Update the deletion contact wording before sharing the site publicly so participants have a real contact route.

Rate limits and sessions are held in memory and reset when the server restarts. For public deployment behind a reverse proxy, configure HTTPS and preserve the client IP correctly; adapt the rate limiter to the trusted proxy setup. Use a persistent private disk for `data/` and `.env`, restrict server access, and make encrypted backups that preserve the matching `DATA_KEY`. The server listens on `0.0.0.0`; expose it only behind HTTPS for non-local use.

This is a demo starter, not a substitute for a production giveaway platform or jurisdiction-specific promotion terms. Do not use it to make real prize promises without adding applicable official rules, eligibility details, deadlines, sponsor disclosures, and a valid deletion contact.
