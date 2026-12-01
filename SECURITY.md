# Security Policy

## Supported versions

Only the latest published version of `@artisanxl/trendyol-api` receives fixes. The project is
pre-1.0, so fixes land in the next patch or minor release rather than being backported.

## Reporting a vulnerability

Please report vulnerabilities **privately** through GitHub:
[Report a vulnerability](https://github.com/ArtisanXL/trendyol-api/security/advisories/new)
(Security tab, "Report a vulnerability"). Do not open a public issue for these.

Include what you can of:

- the affected version and your Node.js version;
- what an attacker can do, and the steps or a proof of concept to reproduce it;
- any suggested fix.

This is a small project with one maintainer. Reports are handled on a best-effort basis; you will
get an acknowledgement in the advisory thread, and the fix and the advisory are published together.
Credit is given in the advisory unless you ask otherwise.

## What counts as a vulnerability

In scope (report privately):

- Leaking `apiKey` / `apiSecret` (for example into error messages, logs or URLs).
- Sending requests, or credentials, to a host other than the configured `baseUrl`.
- Problems in the published npm package or the release pipeline (supply chain, provenance).

Out of scope (open a normal issue):

- Vulnerabilities in the Trendyol API itself; report those to Trendyol.
- Misuse of the library, such as committing credentials to a repository.

If you accidentally exposed your Trendyol API key or secret, rotate it in the Trendyol seller panel.
