# Security Policy

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for security vulnerabilities.

- Open a [private security advisory](https://github.com/popnow-ai/node-red-contrib-popnow/security/advisories/new) on GitHub, or
- Email **support@popnow.ai** with `Security` in the subject line.

Include the affected package version, a clear description of the issue, and steps to reproduce. Never share a live `POPNOW_API_KEY`; revoke exposed keys immediately in the [PopNow API console](https://popnow.ai/api/console/keys).

## Handling Secrets

- Store your PopNow API key in the encrypted `popnow-config` credentials field or in the `POPNOW_API_KEY` environment variable rather than hardcoding it in Node-RED flow JSON exports.
- Do not log `Authorization` headers or short-lived asset URLs in debug nodes in shared environments.
- Use an HTTPS base URL without credentials, a query or a fragment. Plain HTTP is accepted only for loopback testing. The client does not follow redirects or automatically retry task submissions.
