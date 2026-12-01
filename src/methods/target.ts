import { InvalidRequestError } from './callOptions.js'

/** The URL as text with any user info removed, so a message never carries a password. */
function redacted(url: URL): string {
  const copy = new URL(url.href)
  copy.username = ''
  copy.password = ''
  return copy.href
}

/**
 * Resolves a caller-supplied path or URL against the site URL by URL rules
 * (`_api/web` stays under the site, `/_api/web` is the server root, an
 * absolute URL is used as is) and refuses it before any I/O when it lands on
 * another origin or carries user info, so credentials only go to the site's
 * host. Internal.
 *
 * @param name The option, for the message (`nextLink`, `requests[2].path`).
 * @param base The site URL, with a trailing slash.
 * @param target What the caller passed.
 * @returns The absolute URL to request.
 * @throws {InvalidRequestError} When the target can't be parsed, is on
 *   another origin, or carries user info.
 */
export function resolveTarget(
  name: string,
  base: string,
  target: string
): string {
  const site = new URL(base)
  let url: URL
  try {
    url = new URL(target, site)
  } catch {
    throw new InvalidRequestError(`${name} must be a valid URL or path`)
  }
  if (url.username !== '' || url.password !== '')
    throw new InvalidRequestError(
      `${name} must not carry user info (got ${redacted(url)})`
    )
  if (url.origin !== site.origin)
    throw new InvalidRequestError(
      `${name} must be on ${site.origin} (got ${url.origin})`
    )
  return url.href
}
