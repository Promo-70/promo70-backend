import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/** Longest trace id the audit log keeps (`trace_id varchar(64)`). */
export const MAX_TRACE_ID = 64;

export interface RequestContextStore {
  traceId: string;
  userId?: bigint | null;
}

export const requestContextStorage = new AsyncLocalStorage<RequestContextStore>();

/**
 * Extracts a safe trace id from incoming headers (`x-request-id` or W3C `traceparent`),
 * or generates a new UUID. Always fits within `VarChar(64)`.
 */
export function resolveTraceId(
  headers: Record<string, string | string[] | undefined> = {},
): string {
  const first = (name: string) => {
    const value = headers[name] ?? headers[name.toLowerCase()];
    return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
  };
  const requestId = first('x-request-id');
  if (requestId) {
    const trimmed = requestId.slice(0, MAX_TRACE_ID);
    if (/^[\w.:-]{1,64}$/.test(trimmed)) {
      return trimmed;
    }
  }
  const traceparent = first('traceparent')?.split('-')[1];
  if (traceparent && /^[0-9a-f]{32}$/.test(traceparent)) {
    return traceparent;
  }
  return randomUUID().slice(0, MAX_TRACE_ID);
}

/** Where the request's trace id is kept, so NestJS Observe and the middleware agree on it. */
const TRACE_ID = Symbol.for('karsys.traceId');

/**
 * The request's trace id, resolved once from its headers and remembered on the request. NestJS
 * Observe names its trace with it and `RequestContextMiddleware` binds it, in whichever order they run.
 */
export function traceIdForRequest(req: unknown): string {
  const carrier = (req ?? {}) as {
    [TRACE_ID]?: string;
    headers?: Record<string, string | string[] | undefined>;
  };
  carrier[TRACE_ID] ??= resolveTraceId(carrier.headers ?? {});
  return carrier[TRACE_ID];
}

/** Returns the active request's trace id, or `undefined` outside a request context. */
export function getRequestTraceId(): string | undefined {
  return requestContextStorage.getStore()?.traceId;
}

/** Returns the authenticated user's internal id in the current request context, or `null`. */
export function getRequestUserId(): bigint | null {
  return requestContextStorage.getStore()?.userId ?? null;
}

/** Records the authenticated user's internal id in the active request context. */
export function setRequestUserId(userId: bigint | null): void {
  const store = requestContextStorage.getStore();
  if (store) {
    store.userId = userId;
  }
}

/** Runs `fn` inside a request context (used by middleware and tests). */
export function runWithRequestContext<T>(ctx: RequestContextStore, fn: () => T): T {
  return requestContextStorage.run(ctx, fn);
}

/**
 * Express middleware that binds a per-request `traceId` in `AsyncLocalStorage` so
 * `AuditService` and `formatGraphQLError` share the exact same identifier (PL-03 RT-03).
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const traceId = traceIdForRequest(req);
    res.setHeader('x-request-id', traceId);
    requestContextStorage.run({ traceId, userId: null }, () => next());
  }
}
