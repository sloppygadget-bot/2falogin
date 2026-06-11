# twofa-login-agent

Agent-friendly CLI for internal sites that require username/password plus phone 2FA. It uses Playwright persistent browser profiles for sessions, accepts caller-supplied credentials, and exposes scraper hooks for tools that need authenticated page access.

It does not bypass 2FA. It can fill credentials, submit a high-confidence login form, then wait while a human approves the phone prompt or completes the challenge through a tunneled browser.

## Install

```bash
npm install
npm run install:browsers
```

## Configure

Copy `sites.example.yaml` to `sites.yaml` and edit the URLs, profile paths, and selectors.

```yaml
sites:
  mantis:
    startUrl: "https://mantis.internal.example.com"
    profileDir: ".profiles/mantis"
    login:
      successSelector: "a[href*='logout'], .my-view-page"
    scraper:
      default: "page-summary"
```

`sites.yaml` and `.profiles/` are ignored by git. Treat profile directories as secrets because they contain authenticated browser cookies.

## Commands

All normal output is JSON Lines so an AI agent can parse progress and decide next steps.

```bash
twofa-login login --site mantis
twofa-login login --site mantis --username "$MANTIS_USER" --password-stdin
twofa-login check --site mantis
twofa-login run --site mantis --target-url https://mantis.internal.example.com/view_all_bug_page.php
twofa-login run --site mantis --target-url https://mantis.internal.example.com/view.php?id=123 --scraper mantis --output out/MANTIS-123
twofa-login probe --url https://mantis.internal.example.com
```

Agents can also manage `sites.yaml` directly:

```bash
twofa-login site list
twofa-login site show --site mantis
twofa-login site set --site mantis \
  --start-url https://mantis.internal.example.com \
  --profile-dir .profiles/mantis \
  --success-selector "a[href*='logout'], .my-view-page" \
  --default-scraper mantis
twofa-login site delete --site mantis
```

`site set` is an upsert: it creates the site if missing and updates only the fields provided. Generated YAML may normalize formatting.

The caller decides where credentials come from. The CLI only accepts them:

```bash
printf '%s\n' "$MANTIS_PASSWORD" | twofa-login login --site mantis --username "$MANTIS_USER" --password-stdin
twofa-login login --site mantis --username-env MANTIS_USER --password-env MANTIS_PASSWORD
twofa-login login --site mantis --username "$MANTIS_USER" --password "$MANTIS_PASSWORD"
```

`--password-stdin` or `--password-env` is usually preferable to `--password` because command-line arguments can appear in shell history or process listings.

If the SSO page requires manual code entry, expose Chromium's local debug port through SSH:

```bash
twofa-login login --site mantis --debug-port 9222
ssh -L 9222:127.0.0.1:9222 user@remote-host
```

Then open `http://127.0.0.1:9222` locally and complete the challenge in the remote browser session.

## Scrapers

Scrapers live in `scrapers/<name>.js` and run only after the CLI has an authenticated Playwright page.

```js
export async function scrape({ page, site, targetUrl, emit }) {
  emit({ event: "custom_scraper_started", site: site.name, targetUrl });
  return {
    url: page.url(),
    title: await page.title()
  };
}
```

Run one:

```bash
twofa-login run --site mantis --target-url https://mantis.internal.example.com/my_view_page.php --scraper page-summary
```

The built-in `page-summary` scraper returns title, final URL, visible text snippet, and up to 50 links.

### Mantis ticket export

The `mantis` scraper exports a ticket page to a folder:

```bash
twofa-login run \
  --site mantis \
  --target-url "https://mantis.internal.example.com/view.php?id=123" \
  --scraper mantis \
  --output out/MANTIS-123
```

Output:

```text
out/MANTIS-123/
├── ticket.md
└── metadata.json
```

With attachments:

```bash
twofa-login run \
  --site mantis \
  --target-url "https://mantis.internal.example.com/view.php?id=123" \
  --scraper mantis \
  --output out/MANTIS-123 \
  --download-assets
```

Output:

```text
out/MANTIS-123/
├── ticket.md
├── metadata.json
└── assets/
    └── 01-error.png
```

Images and attachments are not embedded as base64. `ticket.md` links to the original attachment URLs by default, or to downloaded files under `assets/` when `--download-assets` is used. This keeps the Markdown readable for AI agents.

## Exit Codes

- `0`: success
- `1`: unexpected failure
- `2`: authentication required or 2FA still pending
- `3`: login page detected but fields are ambiguous
- `4`: credentials missing or unreadable
- `5`: scraper failed

## Safety Defaults

- Credentials are supplied by the caller only when login is needed.
- Credential values are never logged.
- Unknown SSO pages are handled conservatively.
- Persistent profiles are created with owner-only permissions.
- Debug ports bind to `127.0.0.1`; use SSH tunneling instead of exposing them publicly.
