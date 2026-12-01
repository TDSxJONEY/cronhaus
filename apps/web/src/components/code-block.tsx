/**
 * Code inspector.
 *
 * This is deliberately not a monospace dump inside a generic box. Payloads are
 * the part of a failed run an operator actually reads, so they get structure:
 * JSON is parsed, pretty-printed, and tokenised; anything else is shown as text.
 *
 * Safety is the reason for the manual tokeniser. No response body is ever
 * injected as HTML — `dangerouslySetInnerHTML` on a target's response would turn
 * an inspection tool into an XSS vector, and the target is not trusted.
 */

import type { ReactNode } from "react";

const TOKEN =
  /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;

const TEXT = "text-ink";
const KEY = "text-accent";
const STRING = "text-ok";
const NUMBER = "text-warn";
const LITERAL = "text-bad";

function renderJsonLine(line: string, lineNumber: number): ReactNode {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  TOKEN.lastIndex = 0;
  while ((match = TOKEN.exec(line)) !== null) {
    if (match.index > cursor) {
      nodes.push(
        <span key={`t-${lineNumber}-${cursor}`} className={TEXT}>
          {line.slice(cursor, match.index)}
        </span>,
      );
    }

    const [full, string, keyColon, number, literal] = match;
    if (string !== undefined) {
      nodes.push(
        <span key={`s-${lineNumber}-${match.index}`} className={keyColon === undefined ? STRING : KEY}>
          {string}
        </span>,
      );
      if (keyColon !== undefined) {
        nodes.push(
          <span key={`c-${lineNumber}-${match.index}`} className={TEXT}>
            {keyColon}
          </span>,
        );
      }
    } else if (number !== undefined) {
      nodes.push(
        <span key={`n-${lineNumber}-${match.index}`} className={NUMBER}>
          {number}
        </span>,
      );
    } else if (literal !== undefined) {
      nodes.push(
        <span key={`l-${lineNumber}-${match.index}`} className={LITERAL}>
          {literal}
        </span>,
      );
    }

    cursor = match.index + full.length;
  }

  if (cursor < line.length) {
    nodes.push(
      <span key={`t-${lineNumber}-end`} className={TEXT}>
        {line.slice(cursor)}
      </span>,
    );
  }

  return (
    <div key={lineNumber} className="whitespace-pre">
      {nodes.length === 0 ? "\u00a0" : nodes}
    </div>
  );
}

function pretty(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/** A readable payload: JSON gets structure, everything else stays verbatim. */
export function payloadText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
      } catch {
        return value;
      }
    }
    return value;
  }
  return pretty(value);
}

export function isJson(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value !== "string") return true;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

export function CodeBlock({
  value,
  emptyLabel = "No payload recorded.",
  className,
}: {
  value: unknown;
  emptyLabel?: string;
  className?: string;
}) {
  const text = payloadText(value);

  if (text.trim() === "") {
    return <p className="px-4 py-6 text-sm text-ink-faint">{emptyLabel}</p>;
  }

  if (!isJson(value)) {
    return (
      <pre
        className={`overflow-x-auto px-4 py-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all text-ink ${className ?? ""}`}
      >
        {text}
      </pre>
    );
  }

  const lines = text.split("\n");
  return (
    <div
      className={`overflow-x-auto px-4 py-3 font-mono text-xs leading-relaxed ${className ?? ""}`}
      aria-label="Formatted payload"
    >
      {lines.map((line, index) => renderJsonLine(line, index))}
    </div>
  );
}