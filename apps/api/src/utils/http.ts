import type { Response } from "express";
import { AppError } from "./errors";

/**
 * Sends deliberate AppErrors as-is and keeps unexpected failures private.
 * Controllers supply a safe operation-specific fallback for unknown errors.
 */
export function sendError(
  res: Response,
  error: unknown,
  fallbackMessage: string
): Response {
  if (error instanceof AppError) {
    return res.status(error.statusCode).json({ error: error.message });
  }

  console.error(error instanceof Error ? error.stack : error);
  return res.status(500).json({ error: fallbackMessage });
}
