# Security Policy

## Threat Model & Built-In Defenses
`@skillfullstack/webintel` processes untrusted URLs and renders untrusted web pages. By default:
- Only `http:` and `https:` protocols are permitted.
- Loopback, RFC1918 private networks, link-local, and cloud metadata endpoints (`169.254.169.254`, `fd00:ec2::254`) are blocked at both DNS preflight and Playwright route interception.
- Bearer tokens and custom auth headers are scoped strictly to `allowedAuthOrigins` and scrubbed from logs, manifests, and reports.

## Reporting a Vulnerability
Please do **not** open a public GitHub issue for security vulnerabilities (such as SSRF bypasses or secret leakage). Report privately to the repository maintainer with reproduction steps and redacted logs.
