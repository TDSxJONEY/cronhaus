/**
 * Webhook signature verification.
 *
 * An inbound webhook arrives from a third party that already knows the job's
 * token, so the URL itself is a bearer secret. The signature is the optional
 * second factor: it proves the body was not modified in flight, which the URL
 * alone cannot — a proxy or a log can rewrite one and not the other.
 *
 * Both helpers are pure and take the body as bytes, because that is what a
 * signature is computed over: parsing JSON first and re-serialising it would
 * change the bytes and break every signature that was ever valid.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

/** The header carrying the signature, per the API contract. */
export const SIGNATURE_HEADER = "x-cronhaus-signature";

/**
 * Sign a raw request body.
 *
 * The algorithm is pinned in the value so a verifier can reject a parameterised
 * scheme it did not choose — a caller sending `sha1=` must not be able to pick its
 * own weakness.
 */
export function signBody(secret: string, body: string | Buffer): string {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
}

export type SignatureCheck =
  | { valid: true }
  | { valid: false; reason: "malformed" | "mismatch" | "unsupported-scheme" };

export function verifyBodySignature(
  secret: string,
  body: string | Buffer,
  signature: string | undefined,
): SignatureCheck {
  if (signature === undefined || signature.trim() === "") {
    // No signature means the caller chose not to sign, which is allowed: the URL
    // secret is the requirement and the signature is belt-and-braces.
    return { valid: true };
  }
  const expected = signBody(secret, body);
  const provided = signature.trim();
  if (!provided.startsWith("sha256=")) {
    return { valid: false, reason: "unsupported-scheme" };
  }
  const expectedBytes = Buffer.from(expected, "utf8");
  const providedBytes = Buffer.from(provided, "utf8");
  if (expectedBytes.length !== providedBytes.length) {
    return { valid: false, reason: "malformed" };
  }
  return timingSafeEqual(expectedBytes, providedBytes) ? { valid: true } : { valid: false, reason: "mismatch" };
}