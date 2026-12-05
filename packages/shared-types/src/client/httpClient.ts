import type { ApiError, ApiResult } from '../api/contracts.js';

export interface HttpClientConfig {
  baseUrl: string;
  getAccessToken: () => Promise<string | null> | string | null;
  onRefreshToken?: () => Promise<string | null>;
  onUnauthorized?: () => void;
}

export class SmartSwitchHttpClient {
  private readonly config: HttpClientConfig;

  constructor(config: HttpClientConfig) {
    this.config = config;
  }

  public isConfigured(): boolean {
    return Boolean(this.config.baseUrl && this.config.baseUrl.trim().length > 0);
  }

  public async request<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: unknown;
      signal?: AbortSignal;
      skipAuth?: boolean;
      timeoutMs?: number;
    } = {}
  ): Promise<ApiResult<T>> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        error: {
          code: 'BACKEND_NOT_CONFIGURED',
          message:
            'Backend API endpoint is not configured yet. Configure the API URL in environment settings once the backend service is deployed.',
        },
      };
    }

    const url = `${this.config.baseUrl.replace(/\/+$/, '')}${path}`;
    const timeoutMs = options.timeoutMs ?? 25_000;
    const execute = async (tokenOverride?: string | null): Promise<Response> => {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }
      if (!options.skipAuth) {
        const token =
          tokenOverride !== undefined ? tokenOverride : await this.config.getAccessToken();
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
      }

      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      const onCallerAbort = () => controller.abort();
      options.signal?.addEventListener('abort', onCallerAbort, { once: true });

      try {
        return await fetch(url, {
          method: options.method ?? 'GET',
          headers,
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
          signal: controller.signal,
        });
      } catch (err) {
        if (timedOut) {
          const timeoutErr = new Error(`Request timed out after ${timeoutMs}ms.`);
          timeoutErr.name = 'TimeoutError';
          throw timeoutErr;
        }
        throw err;
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onCallerAbort);
      }
    };

    try {
      let response = await execute();

      if (response.status === 401 && !options.skipAuth && this.config.onRefreshToken) {
        const refreshed = await this.config.onRefreshToken();
        if (refreshed) {
          response = await execute(refreshed);
        } else {
          this.config.onUnauthorized?.();
        }
      } else if (response.status === 401 && !options.skipAuth) {
        this.config.onUnauthorized?.();
      }

      if (!response.ok) {
        const errBody = (await response.json().catch(() => null)) as
          | { code?: ApiError['code']; message?: string; details?: Record<string, string> }
          | null;

        return {
          ok: false,
          error: {
            code: errBody?.code ?? mapStatusToCode(response.status),
            message:
              errBody?.message ??
              `Request failed with status ${response.status}.`,
            status: response.status,
            details: errBody?.details,
          },
        };
      }

      if (response.status === 204) {
        return { ok: true, data: undefined as T };
      }

      const rawJson = (await response.json()) as unknown;
      const unwrapped =
        rawJson &&
        typeof rawJson === 'object' &&
        'success' in rawJson &&
        (rawJson as { success: unknown }).success === true &&
        'data' in rawJson
          ? (rawJson as { data: T }).data
          : (rawJson as T);
      return { ok: true, data: unwrapped };
    } catch (err) {
      if (err instanceof Error && err.name === 'TimeoutError') {
        return {
          ok: false,
          error: {
            code: 'NETWORK_UNAVAILABLE',
            message: 'Request timed out waiting for the SMART SWITCH backend server.',
          },
        };
      }
      if (err instanceof Error && err.name === 'AbortError') {
        return {
          ok: false,
          error: { code: 'ABORTED', message: 'Request was cancelled.' },
        };
      }
      return {
        ok: false,
        error: {
          code: 'NETWORK_UNAVAILABLE',
          message:
            'Unable to reach the SMART SWITCH backend server. Check your internet connection or server availability.',
        },
      };
    }
  }
}

function mapStatusToCode(status: number): ApiError['code'] {
  switch (status) {
    case 400:
      return 'VALIDATION_ERROR';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 504:
      return 'COMMAND_TIMEOUT';
    default:
      return 'SERVER_ERROR';
  }
}
