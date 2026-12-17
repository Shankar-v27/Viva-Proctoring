import axios, { AxiosError } from 'axios';
import type { ApiErrorResponse } from '@/types/api';

const useProxy = import.meta.env.VITE_USE_DEV_PROXY !== 'false';
export const API_BASE_URL = useProxy
  ? ''
  : (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080').replace(/\/$/, '');

export const WS_BASE_URL = (import.meta.env.VITE_WS_BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
export const PYTHON_INFO_URL = useProxy
  ? '/ai-proxy'
  : (import.meta.env.VITE_PYTHON_AI_BASE_URL || 'http://localhost:8001').replace(/\/$/, '');

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 65000,
});

export class NormalizedApiError extends Error {
  status: number;
  code: string;
  path?: string;

  constructor(status: number, code: string, message: string, path?: string) {
    super(message);
    this.name = 'NormalizedApiError';
    this.status = status;
    this.code = code;
    this.path = path;
  }
}

export function extractErrorMessage(err: unknown): NormalizedApiError {
  if (err instanceof NormalizedApiError) {
    return err;
  }
  if (axios.isAxiosError(err)) {
    const axErr = err as AxiosError<ApiErrorResponse>;
    const status = axErr.response?.status ?? 0;
    const data = axErr.response?.data;
    if (data && typeof data === 'object') {
      return new NormalizedApiError(
        status,
        data.error || `HTTP_${status}`,
        data.message || axErr.message || 'Backend request failed',
        data.path
      );
    }
    if (axErr.code === 'ERR_NETWORK' || status === 0) {
      return new NormalizedApiError(0, 'NETWORK_UNREACHABLE', 'Spring Boot backend is unreachable at configured API base URL');
    }
    return new NormalizedApiError(status, `HTTP_${status}`, axErr.message);
  }
  if (err instanceof Error) {
    return new NormalizedApiError(0, 'UNKNOWN_ERROR', err.message);
  }
  return new NormalizedApiError(0, 'UNKNOWN_ERROR', 'Unexpected error occurred');
}

apiClient.interceptors.response.use(
  (response) => response,
  (error) => Promise.reject(extractErrorMessage(error))
);
