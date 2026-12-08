import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { SplitError } from "../domain/splits.js";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_JSON"
  | "INVALID_SPLIT"
  | "UNAUTHORIZED"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INTERNAL_ERROR";

export interface ErrorDetail {
  path: string;
  message: string;
}

/**
 * Every error leaves the API in the same shape:
 * { "error": { "code": "NOT_FOUND", "message": "...", "details": [...] } }
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message);
    this.name = "AppError";
  }

  static notFound(what: string): AppError {
    return new AppError(404, "NOT_FOUND", `${what} not found`);
  }

  static conflict(message: string): AppError {
    return new AppError(409, "CONFLICT", message);
  }

  static forbidden(message: string): AppError {
    return new AppError(403, "FORBIDDEN", message);
  }

  static unauthorized(message = "Sign in to use this endpoint"): AppError {
    return new AppError(401, "UNAUTHORIZED", message);
  }
}

export function fromZod(error: ZodError): AppError {
  return new AppError(
    400,
    "VALIDATION_ERROR",
    "The request is not valid",
    error.issues.map((issue) => ({
      path: issue.path.join(".") || "(body)",
      message: issue.message,
    })),
  );
}

export const notFoundRoute: RequestHandler = (req, _res, next) => {
  next(new AppError(404, "NOT_FOUND", `No route for ${req.method} ${req.path}`));
};

export function errorHandler(log: (message: string) => void = console.error): ErrorRequestHandler {
  return (err: unknown, _req, res, _next) => {
    let appError: AppError;
    if (err instanceof AppError) appError = err;
    else if (err instanceof ZodError) appError = fromZod(err);
    else if (err instanceof SplitError) {
      appError = new AppError(422, "INVALID_SPLIT", err.message, [
        { path: err.path, message: err.message },
      ]);
    } else if (isBodyParserError(err)) {
      appError = new AppError(400, "INVALID_JSON", "The request body is not valid JSON");
    } else {
      log(err instanceof Error ? (err.stack ?? err.message) : String(err));
      appError = new AppError(500, "INTERNAL_ERROR", "Something went wrong on our side");
    }

    res.status(appError.status).json({
      error: {
        code: appError.code,
        message: appError.message,
        ...(appError.details ? { details: appError.details } : {}),
      },
    });
  };
}

function isBodyParserError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "type" in err &&
    (err as { type: unknown }).type === "entity.parse.failed"
  );
}
