/**
 * Opaque keyset cursors, shared by every paginated listing.
 *
 * Ids are random uuid v4, so they carry no creation order and cannot be the sort
 * key. `created_at` can, and is stable once paired with the id as a tiebreaker —
 * which also means a malformed cursor is a client bug, not a silent wrong page.
 */

export class CursorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CursorError";
  }
}

export interface CursorPosition {
  readonly createdAt: Date;
  readonly id: string;
}

export function encodeCursor(position: CursorPosition): string {
  return Buffer.from(
    JSON.stringify({ createdAt: position.createdAt.toISOString(), id: position.id }),
    "utf8",
  ).toString("base64url");
}

export function decodeCursor(cursor: string): CursorPosition {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw new CursorError("cursor is malformed");
  }
  const shape = parsed as { createdAt?: unknown; id?: unknown };
  if (
    typeof shape.createdAt !== "string" ||
    typeof shape.id !== "string" ||
    Number.isNaN(new Date(shape.createdAt).getTime())
  ) {
    throw new CursorError("cursor is malformed");
  }
  return { createdAt: new Date(shape.createdAt), id: shape.id };
}