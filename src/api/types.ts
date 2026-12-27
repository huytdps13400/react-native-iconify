/**
 * Icon data structure from Iconify API
 */
export interface IconData {
  /** Icon name (e.g., "mdi:home") */
  name: string;
  /** SVG body content */
  body: string;
  /** Icon width */
  width: number;
  /** Icon height */
  height: number;
  /** Left offset */
  left?: number;
  /** Top offset */
  top?: number;
  /** Rotation in degrees */
  rotate?: number;
  /** Horizontal flip */
  hFlip?: boolean;
  /** Vertical flip */
  vFlip?: boolean;
}

/**
 * Options for fetching icon data
 */
export interface FetchOptions {
  /** Request timeout in milliseconds (default: 5000) */
  timeout?: number;
  /** Maximum retry attempts (default: 3) */
  maxRetries?: number;
  /** Abort signal for cancellation */
  signal?: AbortSignal;
  /** Custom API hosts (overrides defaults) */
  hosts?: string[];
}

/**
 * Iconify API configuration
 */
export interface IconifyConfig {
  /** API hosts in priority order */
  hosts: string[];
  /** Default timeout for requests */
  timeout: number;
  /** Maximum retries on failure */
  maxRetries: number;
}

/**
 * Fields an icon, an alias or a whole collection can set in Iconify JSON.
 * `rotate` counts quarter turns.
 */
export type IconifyIconFields = Partial<Omit<IconData, 'name'>>;

/**
 * Raw icon data from Iconify API response
 */
export interface IconifyAPIResponse extends IconifyIconFields {
  prefix: string;
  icons: Record<string, IconifyIconFields>;
  aliases?: Record<string, IconifyIconFields & { parent: string }>;
}

/**
 * Error types for API operations
 */
export class IconifyAPIError extends Error {
  constructor(
    message: string,
    public code: 'NETWORK_ERROR' | 'TIMEOUT' | 'INVALID_RESPONSE' | 'NOT_FOUND' | 'PARSE_ERROR',
    public details?: unknown
  ) {
    super(message);
    this.name = 'IconifyAPIError';
  }
}
