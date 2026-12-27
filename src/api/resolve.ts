import type { IconData, IconifyAPIResponse, IconifyIconFields } from './types';

/** Iconify's default for a collection that sets no dimensions of its own. */
export const DEFAULT_ICON_SIZE = 16;

/** Aliases may point at other aliases; a longer chain than this is a loop. */
const MAX_ALIAS_DEPTH = 6;

/**
 * Read one icon from an Iconify JSON response, following aliases.
 *
 * An alias can flip or rotate its parent: `fa:chevron-right` is
 * `fa:chevron-left` with `hFlip`. Those transformations are written into the
 * body, so whoever renders the icon only needs its body and view box.
 *
 * Both the runtime loader and the release bundler read icons through this, so
 * an icon looks the same in development and in a release build.
 *
 * @returns null when the response does not contain the icon
 */
export function resolveIcon(
  response: IconifyAPIResponse,
  name: string
): Omit<IconData, 'name'> | null {
  let merged: IconifyIconFields = {};
  let current = name;

  for (let depth = 0; depth < MAX_ALIAS_DEPTH; depth++) {
    const icon = response.icons?.[current];
    if (icon) {
      return toIconData(mergeFields(icon, merged), response);
    }

    const alias = response.aliases?.[current];
    if (!alias?.parent) {
      return null;
    }
    const { parent, ...fields } = alias;
    merged = mergeFields(fields, merged);
    current = parent;
  }

  return null;
}

/** The child overrides sizes, while its flips and rotation add to the parent's. */
function mergeFields(
  parent: IconifyIconFields,
  child: IconifyIconFields
): IconifyIconFields {
  return {
    ...parent,
    ...child,
    hFlip: !!parent.hFlip !== !!child.hFlip,
    vFlip: !!parent.vFlip !== !!child.vFlip,
    rotate: ((parent.rotate ?? 0) + (child.rotate ?? 0)) % 4
  };
}

function toIconData(
  icon: IconifyIconFields,
  defaults: IconifyIconFields
): Omit<IconData, 'name'> {
  const left = icon.left ?? defaults.left ?? 0;
  const top = icon.top ?? defaults.top ?? 0;
  const width = icon.width ?? defaults.width ?? DEFAULT_ICON_SIZE;
  const height = icon.height ?? defaults.height ?? DEFAULT_ICON_SIZE;
  const body = icon.body ?? '';
  const turns = (((icon.rotate ?? 0) % 4) + 4) % 4;

  if (!icon.hFlip && !icon.vFlip && turns === 0) {
    return { body, left, top, width, height };
  }

  // Applied right to left: move the icon's centre to the origin, flip, rotate,
  // then move it to the centre of the new view box, which starts at 0,0.
  const turned = turns % 2 === 1;
  const newWidth = turned ? height : width;
  const newHeight = turned ? width : height;
  const transform = [
    `translate(${newWidth / 2} ${newHeight / 2})`,
    turns ? `rotate(${turns * 90})` : '',
    icon.hFlip || icon.vFlip
      ? `scale(${icon.hFlip ? -1 : 1} ${icon.vFlip ? -1 : 1})`
      : '',
    `translate(${-(left + width / 2)} ${-(top + height / 2)})`
  ]
    .filter(Boolean)
    .join(' ');

  return {
    body: `<g transform="${transform}">${body}</g>`,
    left: 0,
    top: 0,
    width: newWidth,
    height: newHeight
  };
}
