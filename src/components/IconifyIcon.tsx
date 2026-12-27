// @ts-nocheck
/**
 * IconifyIcon Component
 *
 * Dynamic icon loading from Iconify API with automatic caching
 * Based on Iconify web component architecture
 */

import React, { useEffect, useRef, useState, useMemo } from "react";
import {
  View,
  ActivityIndicator,
  type StyleProp,
  type ViewStyle,
} from "react-native";
// Lazy-load SvgXml to avoid Bridgeless mode initialization issues
// import { SvgXml } from "react-native-svg";
import { getCacheKey, loadIcon } from "../api";
import { createCache, TurboCache } from "../cache";
import type { IconifyIconProps } from "./types";
import type { IconData } from "../api/types";

// Lazy-loaded SvgXml component
let SvgXml: any = null;
function getSvgXml() {
  if (!SvgXml) {
    SvgXml = require("react-native-svg").SvgXml;
  }
  return SvgXml;
}

// Import bundled icons (generated at build time for production)
// Metro bundler requires static imports - we use a single require with try-catch
// The path must be resolvable at build time (no dynamic string concatenation)
let BUNDLED_ICONS: Record<string, IconData> = {};

function loadBundledIcons() {
  try {
    // Metro will resolve this to the correct file (.ts in dev, .js in compiled)
    // This works because Metro/Node module resolution handles extension resolution
    const bundled = require("../bundled-icons.generated");
    const icons = bundled.BUNDLED_ICONS || bundled.default?.BUNDLED_ICONS;
    
    if (icons && Object.keys(icons).length > 0) {
      if (__DEV__) {
        console.log(
          `[Iconify] Loaded ${Object.keys(icons).length} bundled icons`
        );
      }
      return icons;
    }
  } catch (err) {
    // Bundle not found (development or first build)
    // Icons will be fetched from API - this is expected behavior
    if (__DEV__) {
      console.log(
        "[Iconify] No bundled icons found, will fetch from API"
      );
    }
  }
  
  return {};
}

BUNDLED_ICONS = loadBundledIcons();

// Icons already loaded in this session, so switching back to one is instant.
const loadedIcons = new Map<string, IconData>();

// Lazy cache initialization to avoid Hermes freezing during module loading
// The cache is created on first use, not at module load time
// null once the native module turned out to be missing
let cache: TurboCache<IconData> | null | undefined;

function getCache(): TurboCache<IconData> | null {
  if (cache === undefined) {
    try {
      cache = createCache<IconData>({
        maxSize: 1000,
        defaultTTL: 24 * 60 * 60 * 1000, // 24 hours
      });
    } catch (err) {
      cache = null;
      if (__DEV__) {
        console.warn(
          "[Iconify] No persistent cache, icons are kept for this session only.",
          err
        );
      }
    }
  }
  return cache;
}

/**
 * Build SVG XML string from icon data
 * Same approach as native package and Iconify web
 */
function buildSvgXml(icon: IconData): string {
  const DEFAULT_SIZE = 16;
  const viewBoxWidth = icon.width ?? DEFAULT_SIZE;
  const viewBoxHeight = icon.height ?? DEFAULT_SIZE;
  const left = icon.left ?? 0;
  const top = icon.top ?? 0;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${viewBoxWidth} ${viewBoxHeight}">${icon.body}</svg>`;
}

/**
 * Merge styles helper (from native package)
 */
function mergeStyles(
  base: StyleProp<ViewStyle> | undefined,
  extra: ViewStyle | undefined
): StyleProp<ViewStyle> | undefined {
  if (!extra) {
    return base;
  }

  if (!base) {
    return extra;
  }

  if (Array.isArray(base)) {
    return [...base, extra];
  }

  return [base, extra];
}

type LoadResult = { name: string; icon?: IconData; error?: Error };

type Transform = { scaleX?: number; scaleY?: number; rotate?: string };

/**
 * IconifyIcon Component
 *
 * Renders dynamic icons from Iconify API with automatic caching
 *
 * @example
 * <IconifyIcon
 *   name="mdi:home"
 *   size={24}
 *   color="blue"
 *   rotate={90}
 *   flip="horizontal"
 *   onLoad={() => console.log('loaded')}
 * />
 */
export function IconifyIcon({
  name,
  size = 24,
  color,
  rotate = 0,
  flip,
  style,
  onLoad,
  onError,
  fallback,
  testID,
  ...viewProps
}: IconifyIconProps) {
  // Check bundled icons SYNCHRONOUSLY for instant rendering
  // This avoids the loading spinner flash for bundled icons
  const readyIcon = BUNDLED_ICONS[name] ?? loadedIcons.get(name) ?? null;

  // What loading `name` led to. It holds for that name only: after `name`
  // changes, the result of the previous one must not be rendered.
  const [result, setResult] = useState<LoadResult | null>(null);
  const current = result?.name === name ? result : null;

  const iconData = readyIcon ?? current?.icon ?? null;
  const error = iconData ? null : current?.error ?? null;
  const loading = !iconData && !error && current !== null;

  // The callbacks are read when they are called, so passing new functions on
  // every render does not load the icon again.
  const callbacks = useRef({ onLoad, onError });
  useEffect(() => {
    callbacks.current = { onLoad, onError };
  });

  useEffect(() => {
    if (BUNDLED_ICONS[name] || loadedIcons.has(name)) {
      callbacks.current.onLoad?.();
      return;
    }

    let cancelled = false;

    async function loadIconData() {
      try {
        const cacheKey = getCacheKey(name);

        // Priority 1: Try the platform cache
        // Check cache BEFORE showing loading indicator
        let icon = (await getCache()?.get(cacheKey)) ?? null;

        if (!icon) {
          // Cache miss - NOW show loading indicator
          if (!cancelled) {
            setResult({ name });
          }

          // Priority 2: Fetch from API
          icon = await loadIcon(name);

          // A cache that cannot save must not hide an icon that has loaded
          getCache()
            ?.set(cacheKey, icon)
            .catch(() => {});
        }

        loadedIcons.set(name, icon);
        if (!cancelled) {
          setResult({ name, icon });
          callbacks.current.onLoad?.();
        }
      } catch (err) {
        if (!cancelled) {
          const error =
            err instanceof Error ? err : new Error("Failed to load icon");
          console.log(
            `[IconifyIcon] ❌ Error loading "${name}":`,
            error.message
          );
          setResult({ name, error });
          callbacks.current.onError?.(error);
        }
      }
    }

    loadIconData();

    return () => {
      cancelled = true;
    };
  }, [name]);

  // Build SVG XML when icon data is loaded
  const xml = useMemo(() => {
    if (!iconData) return null;
    return buildSvgXml(iconData);
  }, [iconData]);

  // Calculate transform style (same as native package)
  const transformStyle = useMemo(() => {
    const transforms: Transform[] = [];

    if (flip === "horizontal" || flip === "both") {
      transforms.push({ scaleX: -1 });
    }

    if (flip === "vertical" || flip === "both") {
      transforms.push({ scaleY: -1 });
    }

    if (typeof rotate === "number" && rotate !== 0) {
      transforms.push({ rotate: `${rotate}deg` });
    }

    return transforms.length ? { transform: transforms as any } : undefined;
  }, [flip, rotate]);

  const mergedStyle = mergeStyles(style, transformStyle);

  // While checking cache (before cache result), show placeholder to avoid layout shift
  // This is different from loading - we only show ActivityIndicator on cache MISS
  if (!iconData && !current) {
    if (fallback) {
      return <>{fallback}</>;
    }
    // Show empty placeholder with same dimensions (no spinner)
    return (
      <View
        {...viewProps}
        style={[{ width: size, height: size }, style]}
        testID={testID ? `${testID}-checking` : undefined}
      />
    );
  }

  // Show fallback during loading (cache miss, fetching from API)
  if (loading && fallback) {
    return <>{fallback}</>;
  }

  // Show loading indicator only on cache MISS (fetching from API)
  if (loading) {
    return (
      <View
        {...viewProps}
        style={[
          {
            width: size,
            height: size,
            justifyContent: "center",
            alignItems: "center",
          },
          style,
        ]}
        testID={testID ? `${testID}-loading` : undefined}
      >
        <ActivityIndicator size="small" color={color || "#999"} />
      </View>
    );
  }

  // Show fallback on error
  if (error && fallback) {
    return <>{fallback}</>;
  }

  // Show error state
  if (error) {
    return (
      <View
        {...viewProps}
        style={[{ width: size, height: size }, style]}
        testID={testID ? `${testID}-error` : undefined}
      />
    );
  }

  // No icon data
  if (!xml) {
    return null;
  }

  // Render with SvgXml (same as native package)
  // Only pass color prop if it's a valid React Native color (not 'currentColor')
  const svgProps: any = {
    xml,
    width: size,
    height: size,
  };

  if (color && color !== "currentColor") {
    svgProps.color = color;
  }

  // Get SvgXml component lazily to avoid Bridgeless mode issues
  const SvgXmlComponent = getSvgXml();

  return (
    <View
      {...viewProps}
      style={[{ width: size, height: size }, mergedStyle]}
      testID={testID}
    >
      <SvgXmlComponent {...svgProps} />
    </View>
  );
}
