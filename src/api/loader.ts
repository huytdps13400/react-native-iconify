import type { IconData } from './types';
import { IconifyAPIError } from './types';
import { queueIcon } from './queue';
import { resolveIcon } from './resolve';

/**
 * Parse and validate icon data from API response
 * @param raw - Raw icon data
 * @param iconName - Full icon name for error messages
 * @returns Validated icon data
 */
export function parseIconData(raw: unknown, iconName?: string): IconData {
  // Type guard
  if (!raw || typeof raw !== 'object') {
    throw new IconifyAPIError(
      `Invalid icon data type${iconName ? ` for ${iconName}` : ''}: expected object, got ${typeof raw}`,
      'PARSE_ERROR'
    );
  }

  const data = raw as Record<string, unknown>;

  // Validate required fields
  if (typeof data.body !== 'string' || !data.body) {
    throw new IconifyAPIError(
      `Missing or invalid "body" field${iconName ? ` for ${iconName}` : ''}`,
      'PARSE_ERROR'
    );
  }

  if (typeof data.width !== 'number' || data.width <= 0) {
    throw new IconifyAPIError(
      `Missing or invalid "width" field${iconName ? ` for ${iconName}` : ''}`,
      'PARSE_ERROR'
    );
  }

  if (typeof data.height !== 'number' || data.height <= 0) {
    throw new IconifyAPIError(
      `Missing or invalid "height" field${iconName ? ` for ${iconName}` : ''}`,
      'PARSE_ERROR'
    );
  }

  // Build icon data with defaults
  const iconData: IconData = {
    name: typeof data.name === 'string' ? data.name : iconName || 'unknown',
    body: data.body,
    width: data.width,
    height: data.height
  };

  // Optional fields
  if (typeof data.left === 'number') {
    iconData.left = data.left;
  }
  if (typeof data.top === 'number') {
    iconData.top = data.top;
  }
  if (typeof data.rotate === 'number') {
    iconData.rotate = data.rotate;
  }
  if (typeof data.hFlip === 'boolean') {
    iconData.hFlip = data.hFlip;
  }
  if (typeof data.vFlip === 'boolean') {
    iconData.vFlip = data.vFlip;
  }

  return iconData;
}

/**
 * Load a single icon from Iconify API. Icons asked for at about the same time
 * share a request.
 * @param iconName - Full icon name (e.g., "mdi:home")
 * @returns Icon data
 */
export async function loadIcon(iconName: string): Promise<IconData> {
  try {
    const { response, name, prefix } = await queueIcon(iconName);
    const icon = resolveIcon(response, name);
    if (!icon) {
      throw new IconifyAPIError(
        `Icon "${name}" not found in prefix "${prefix}"`,
        'NOT_FOUND'
      );
    }
    return parseIconData({ name: iconName, ...icon }, iconName);
  } catch (error) {
    if (error instanceof IconifyAPIError) {
      throw error;
    }
    throw new IconifyAPIError(
      `Failed to load icon "${iconName}": ${error instanceof Error ? error.message : 'Unknown error'}`,
      'NETWORK_ERROR',
      error
    );
  }
}

/**
 * Load multiple icons from Iconify API, with one request per collection.
 * Rejects if any of them cannot be loaded.
 * @param iconNames - Array of icon names
 * @returns Array of icon data (in same order as input)
 */
export async function loadIcons(iconNames: string[]): Promise<IconData[]> {
  return Promise.all(iconNames.map(loadIcon));
}
