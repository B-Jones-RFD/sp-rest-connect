# Security Policy

This package handles Windows credentials and implements NTLMv2 authentication,
so security reports are taken seriously.

## Supported versions

| Version | Supported                             |
| ------- | ------------------------------------- |
| 6.x     | Yes                                   |
| 5.x     | Security fixes only, until 2027-06-01 |
| < 5.0   | No                                    |

## Reporting a vulnerability

Please **do not** open a public issue for security problems.

Use GitHub's private vulnerability reporting:
<https://github.com/B-Jones-RFD/sp-rest-connect/security/advisories/new>.

Include what you found, how to reproduce it, and the version affected. You
should hear back within a week. If the report is confirmed, a fix will be
released as a patch and a GitHub Security Advisory published once it is
available.

## Scope notes

- **Where credentials are held:** in memory, for the lifetime of a connection
  or standalone action. Nothing is written to disk.
- **Which host receives them:** only the origin named by `protocol` and
  `site`. Every request is resolved against the site URL. A caller-supplied
  target, such as a `nextLink` for `getNextPage`, `getNextListContentsPage`
  or `getNextFolderContentsPage`, or a batch sub-request's `path`, is refused
  with `INVALID_REQUEST` before anything is sent when it is on another origin
  or carries user info.
- **What a caller can't change:** options an action doesn't take are
  ignored, so a call can't be redirected or have its credentials or headers
  replaced. `Authorization`, `Connection` and `Host` are set by the handshake
  and can't be overridden.
- **The handshake:** NTLMv2 through
  [`@b-jones-rfd/ntlm-handshake`](https://github.com/B-Jones-RFD/ntlm-handshake),
  from the same author. It won't downgrade to NTLMv1 or LM responses. No
  workstation name is sent unless `workstation` is set, so the client's host
  name is not disclosed.
- **What is logged:** nothing; the package doesn't log. A `Failure`'s `error`
  and `details` never contain the password or the request digest.
- **TLS:** verification is on by default. `agentOptions.ca` and
  `agentOptions.rejectUnauthorized` exist so it can be configured per
  connection without turning it off process-wide.
