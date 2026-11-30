import { describe, expect, it } from "vitest";
import { SIGNATURE_HEADER, signBody, verifyBodySignature } from "../webhook.js";

const SECRET = "whsec_test_token_1234567890";
const BODY = JSON.stringify({ event: "job.created", id: 42 });

describe("signBody", () => {
  it("prefixes the algorithm so a verifier can reject a scheme it did not choose", () => {
    const signature = signBody(SECRET, BODY);
    expect(signature.startsWith("sha256=")).toBe(true);
    expect(signature).toHaveLength("sha256=".length + 64);
  });

  it("is deterministic for the same secret and body", () => {
    expect(signBody(SECRET, BODY)).toBe(signBody(SECRET, BODY));
  });

  it("differs per byte of body and per secret", () => {
    expect(signBody(SECRET, BODY)).not.toBe(signBody(SECRET, `${BODY} `));
    expect(signBody("other", BODY)).not.toBe(signBody(SECRET, BODY));
  });

  it("signs bytes, not a string, so a buffer and its text agree", () => {
    expect(signBody(SECRET, Buffer.from(BODY, "utf8"))).toBe(signBody(SECRET, BODY));
  });
});

describe("verifyBodySignature", () => {
  it("accepts a signature it made itself", () => {
    const signature = signBody(SECRET, BODY);
    expect(verifyBodySignature(SECRET, BODY, signature)).toEqual({ valid: true });
  });

  it("accepts a missing signature: signing is optional, the URL secret is not", () => {
    expect(verifyBodySignature(SECRET, BODY, undefined)).toEqual({ valid: true });
    expect(verifyBodySignature(SECRET, BODY, "   ")).toEqual({ valid: true });
  });

  it("rejects a body that changed after signing", () => {
    const signature = signBody(SECRET, BODY);
    expect(verifyBodySignature(SECRET, `${BODY}x`, signature)).toEqual({
      valid: false,
      reason: "mismatch",
    });
  });

  it("rejects a signature made with a different secret", () => {
    expect(verifyBodySignature(SECRET, BODY, signBody("wrong", BODY))).toEqual({
      valid: false,
      reason: "mismatch",
    });
  });

  it("rejects a scheme it did not pin", () => {
    const signature = signBody(SECRET, BODY);
    expect(verifyBodySignature(SECRET, BODY, signature.replace("sha256=", "sha1="))).toEqual({
      valid: false,
      reason: "unsupported-scheme",
    });
  });

  it("rejects a truncated signature rather than comparing unequal lengths", () => {
    const signature = signBody(SECRET, BODY);
    expect(verifyBodySignature(SECRET, BODY, signature.slice(0, 20))).toEqual({
      valid: false,
      reason: "malformed",
    });
  });

  it("declares the header it expects", () => {
    expect(SIGNATURE_HEADER).toBe("x-cronhaus-signature");
  });
});