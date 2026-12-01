/**
 * Inspector payload formatting.
 *
 * The rule being protected is that a JSON body is shown as JSON — parseable,
 * pretty-printed — while anything else is preserved verbatim and never parsed or
 * rendered as markup. A target's response is untrusted input, so this boundary
 * matters more than it looks.
 */

import { describe, expect, it } from "vitest";
import { isJson, payloadText } from "../code-block";

describe("payloadText", () => {
  it("pretty-prints a JSON string so it can be read as structure", () => {
    expect(payloadText('{"ok":false,"code":404}')).toBe('{\n  "ok": false,\n  "code": 404\n}');
  });

  it("pretty-prints a structured value", () => {
    expect(payloadText({ ok: true })).toBe('{\n  "ok": true\n}');
  });

  it("leaves a non-JSON body exactly as stored", () => {
    const html = "<!DOCTYPE html>\n<html><body>Cannot GET /</body></html>";
    expect(payloadText(html)).toBe(html);
  });

  it("leaves malformed JSON alone rather than guessing", () => {
    expect(payloadText("{not json")).toBe("{not json");
  });

  it("renders an absent payload as nothing", () => {
    expect(payloadText(null)).toBe("");
    expect(payloadText(undefined)).toBe("");
  });
});

describe("isJson", () => {
  it("accepts objects and JSON strings", () => {
    expect(isJson({ a: 1 })).toBe(true);
    expect(isJson("[1,2,3]")).toBe(true);
    expect(isJson('{"ok":true}')).toBe(true);
  });

  it("rejects HTML, plain text, and malformed JSON", () => {
    expect(isJson("<html>Cannot GET /</html>")).toBe(false);
    expect(isJson("plain text")).toBe(false);
    expect(isJson("{oops")).toBe(false);
    expect(isJson(null)).toBe(false);
  });
});