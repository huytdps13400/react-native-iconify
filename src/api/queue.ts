import type { IconifyAPIResponse } from './types';
import { fetchCollectionIcons, parseIconName } from './fetch';

export interface QueuedIcon {
  prefix: string;
  name: string;
  response: IconifyAPIResponse;
}

/**
 * How long to wait for more icons. The icons of a screen are asked for one by
 * one, each after its own lookup in the native cache.
 */
const BATCH_DELAY_MS = 10;

/** Keeps the URL short enough for any proxy, the same limit Iconify's own components use. */
const MAX_NAMES_LENGTH = 450;

/** Anything else is sent on its own, so that it can only fail itself. */
const VALID_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

interface Waiting {
  resolve: (response: IconifyAPIResponse) => void;
  reject: (error: unknown) => void;
}

const waiting = new Map<string, Map<string, Waiting>>();
const requested = new Map<string, Promise<IconifyAPIResponse>>();
let timer: ReturnType<typeof setTimeout> | null = null;

/**
 * Ask for an icon. Icons of the same collection are requested together, and an
 * icon that is already on its way is not requested again.
 */
export async function queueIcon(iconName: string): Promise<QueuedIcon> {
  const { prefix, name } = parseIconName(iconName);

  let response = requested.get(iconName);
  if (!response) {
    response = new Promise<IconifyAPIResponse>((resolve, reject) => {
      const icons = waiting.get(prefix) ?? new Map<string, Waiting>();
      icons.set(name, { resolve, reject });
      waiting.set(prefix, icons);
    });
    requested.set(iconName, response);
    timer ??= setTimeout(flush, BATCH_DELAY_MS);
  }

  return { prefix, name, response: await response };
}

function flush(): void {
  timer = null;
  const collections = [...waiting];
  waiting.clear();

  for (const [prefix, icons] of collections) {
    for (const names of splitNames([...icons.keys()])) {
      const settle = (done: (icon: Waiting) => void) => {
        for (const name of names) {
          requested.delete(`${prefix}:${name}`);
          done(icons.get(name)!);
        }
      };
      fetchCollectionIcons(prefix, names).then(
        (response) => settle((icon) => icon.resolve(response)),
        (error) => settle((icon) => icon.reject(error))
      );
    }
  }
}

/** Sorted, so the same icons give the same URL and can come from the CDN cache. */
function splitNames(names: string[]): string[][] {
  const batches: string[][] = [];
  let batch: string[] = [];
  let length = 0;

  for (const name of [...names].sort()) {
    if (!VALID_NAME.test(name)) {
      batches.push([name]);
      continue;
    }
    if (batch.length > 0 && length + name.length + 1 > MAX_NAMES_LENGTH) {
      batches.push(batch);
      batch = [];
      length = 0;
    }
    batch.push(name);
    length += name.length + 1;
  }

  if (batch.length > 0) {
    batches.push(batch);
  }
  return batches;
}
