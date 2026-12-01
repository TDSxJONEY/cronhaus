/**
 * The rules a job form is born under.
 *
 * These mirror the API's method/body rule (RFC 9110 §9.3.1). The point of
 * testing them here is that the default a new job starts from must already be
 * sendable: a form that prefills a body on a GET hands the operator a job whose
 * every attempt is guaranteed to fail, which is exactly what was happening.
 */

import { describe, expect, it } from "vitest";
import { DEFAULT_BODY, bodyMethodProblem, initialBodyText } from "../job-form-defaults.js";

describe("initialBodyText", () => {
  it("starts a new job with no body, because the form's first method is GET", () => {
    expect(initialBodyText(undefined)).toBe("");
  });

  it("offers the sample body on a new job whose method can carry one", () => {
    expect(initialBodyText({ method: "POST", body: null })).toBe(DEFAULT_BODY);
    expect(initialBodyText({ method: "PATCH", body: null })).toBe(DEFAULT_BODY);
  });

  it("stays empty on a GET or HEAD job that has no body", () => {
    expect(initialBodyText({ method: "GET", body: null })).toBe("");
    expect(initialBodyText({ method: "HEAD", body: null })).toBe("");
  });

  it("shows an existing body verbatim, even when the pairing is invalid", () => {
    // The operator has to be able to see the thing they need to delete, so an
    // invalid stored body is displayed rather than silently emptied.
    expect(initialBodyText({ method: "GET", body: { source: "cronhaus" } })).toBe(
      '{\n  "source": "cronhaus"\n}',
    );
  });
});

describe("bodyMethodProblem", () => {
  it("only objects to typed text on a method that cannot carry a body", () => {
    expect(bodyMethodProblem("GET", "")).toBeNull();
    expect(bodyMethodProblem("GET", "   ")).toBeNull();
    expect(bodyMethodProblem("HEAD", "")).toBeNull();
    expect(bodyMethodProblem("GET", '{"a":1}')).toBe("a GET request cannot carry a body");
    expect(bodyMethodProblem("HEAD", '{"a":1}')).toBe("a HEAD request cannot carry a body");
  });

  it("allows a body on every method that can carry one", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(bodyMethodProblem(method, '{"a":1}')).toBeNull();
      expect(bodyMethodProblem(method, "")).toBeNull();
    }
  });
});