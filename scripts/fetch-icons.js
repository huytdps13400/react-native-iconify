#!/usr/bin/env node
/**
 * Icon Fetcher with Caching
 *
 * Fetches icon data from Iconify API and caches locally.
 * Uses cache to speed up subsequent builds.
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const { resolveIcon } = require('../lib/api/resolve.js');

const CACHE_DIR = path.join(process.cwd(), '.iconify-cache');
const CACHE_MANIFEST = path.join(CACHE_DIR, 'manifest.json');

/** Icons per request when bundling */
const BATCH_SIZE = 50;
const API_BASE = 'https://api.iconify.design';

// API hosts for redundancy
const API_HOSTS = [
  'https://api.iconify.design',
  'https://api.simplesvg.com',
  'https://api.unisvg.com',
];

/**
 * Ensure cache directory exists
 */
function ensureCacheDir() {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

/**
 * Load cache manifest
 */
function loadCacheManifest() {
  if (!fs.existsSync(CACHE_MANIFEST)) {
    return {
      version: '1.0',
      createdAt: new Date().toISOString(),
      icons: {},
    };
  }

  try {
    return JSON.parse(fs.readFileSync(CACHE_MANIFEST, 'utf-8'));
  } catch (err) {
    console.warn('⚠️  [Iconify] Failed to load cache manifest, creating new one');
    return { version: '1.0', createdAt: new Date().toISOString(), icons: {} };
  }
}

/**
 * Save cache manifest
 */
function saveCacheManifest(manifest) {
  ensureCacheDir();
  manifest.updatedAt = new Date().toISOString();
  fs.writeFileSync(CACHE_MANIFEST, JSON.stringify(manifest, null, 2));
}

/**
 * Get cache file path for icon
 */
function getCacheFilePath(iconName) {
  // v2: flips, rotations and default sizes are applied before saving
  const safeName = iconName.replace(':', '.');
  return path.join(CACHE_DIR, `${safeName}.v2.json`);
}

/**
 * Get icon from cache
 */
function getFromCache(iconName) {
  const filePath = getCacheFilePath(iconName);

  if (!fs.existsSync(filePath)) {
    return null;
  }

  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch (err) {
    console.warn(`⚠️  [Iconify] Failed to read cache for ${iconName}`);
    return null;
  }
}

/**
 * Save icon to cache
 */
function saveToCache(iconName, iconData) {
  ensureCacheDir();
  const filePath = getCacheFilePath(iconName);
  fs.writeFileSync(filePath, JSON.stringify(iconData, null, 2));
}

/**
 * Fetch several icons of one collection in a single request, trying the next
 * host when one fails. Returns the Iconify JSON response.
 */
async function fetchBatch(prefix, names) {
  const query = names.map(encodeURIComponent).join(',');
  let lastError;

  for (const host of API_HOSTS) {
    try {
      return await getJson(`${host}/${prefix}.json?icons=${query}`);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('error', reject);
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode} from ${url}`));
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(new Error(`Invalid response from ${url}: ${err.message}`));
        }
      });
    }).on('error', reject);
  });
}

/**
 * Fetch icon from Iconify API
 */
async function fetchFromAPI(iconName) {
  const [prefix, name] = iconName.split(':');

  if (!prefix || !name) {
    throw new Error(`Invalid icon name: ${iconName}`);
  }

  const iconData = resolveIcon(await fetchBatch(prefix, [name]), name);
  if (!iconData) {
    throw new Error(`Icon "${iconName}" not found`);
  }
  return iconData;
}

/** Group icon names into requests: one collection each, at most BATCH_SIZE icons. */
function toBatches(iconNames) {
  const byPrefix = new Map();
  for (const iconName of iconNames) {
    const prefix = iconName.split(':')[0];
    byPrefix.set(prefix, [...(byPrefix.get(prefix) || []), iconName]);
  }

  const batches = [];
  for (const [prefix, names] of byPrefix) {
    for (let i = 0; i < names.length; i += BATCH_SIZE) {
      batches.push({ prefix, iconNames: names.slice(i, i + BATCH_SIZE) });
    }
  }
  return batches;
}

/**
 * Fetch icons with caching
 */
async function fetchIcons(iconNames, options = {}) {
  const {
    useCache = true,
    onProgress = null,
  } = options;

  ensureCacheDir();

  const manifest = loadCacheManifest();
  const results = {};
  const toFetch = [];

  // Check cache first
  if (useCache) {
    iconNames.forEach(iconName => {
      const cached = getFromCache(iconName);
      if (cached) {
        results[iconName] = cached;
      } else {
        toFetch.push(iconName);
      }
    });

    if (toFetch.length < iconNames.length) {
      console.log(`   Cache hit: ${iconNames.length - toFetch.length}/${iconNames.length} icons`);
    }
  } else {
    toFetch.push(...iconNames);
  }

  // Fetch missing icons
  if (toFetch.length > 0) {
    console.log(`   Fetching ${toFetch.length} icons from API...`);

    let fetched = 0;
    let failed = 0;

    for (const { prefix, iconNames: batch } of toBatches(toFetch)) {
      // Small delay to avoid rate limiting
      if (fetched + failed > 0) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }

      let response = null;
      let requestError = null;
      try {
        response = await fetchBatch(prefix, batch.map(iconName => iconName.slice(prefix.length + 1)));
      } catch (err) {
        requestError = err;
      }

      for (const iconName of batch) {
        if (onProgress) {
          onProgress({ current: fetched + failed + 1, total: toFetch.length, iconName });
        }

        try {
          const iconData = response && resolveIcon(response, iconName.slice(prefix.length + 1));
          if (!iconData) {
            throw requestError || new Error(`Icon "${iconName}" not found`);
          }
          results[iconName] = iconData;

          // Save to cache
          saveToCache(iconName, iconData);
          manifest.icons[iconName] = {
            fetchedAt: new Date().toISOString(),
          };

          fetched++;
        } catch (err) {
          console.error(`   ❌ Failed to fetch ${iconName}: ${err.message}`);
          failed++;
        }
      }
    }

    // Save manifest
    saveCacheManifest(manifest);

    console.log(`   ✅ Fetched ${fetched} icons successfully`);
    if (failed > 0) {
      console.log(`   ❌ Failed to fetch ${failed} icons`);
    }
  }

  return results;
}

/**
 * Fetch every visible icon name in a collection, for safelist glob expansion
 * ("mdi:weather-*"). Cached in .iconify-cache/collection-<prefix>.json.
 */
async function fetchCollectionIcons(prefix, hostIndex = 0, useCache = true) {
  const cacheFile = path.join(CACHE_DIR, `collection-${prefix}.json`);

  if (useCache && fs.existsSync(cacheFile)) {
    try {
      return JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
    } catch (err) {
      // Corrupt cache entry - refetch below
    }
  }

  const host = API_HOSTS[hostIndex] || API_HOSTS[0];
  const url = `${host}/collection?prefix=${prefix}`;

  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      let data = '';

      res.on('data', chunk => data += chunk);

      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          const hidden = new Set(json.hidden || []);
          const names = new Set();

          (json.uncategorized || []).forEach((name) => names.add(name));
          Object.values(json.categories || {}).forEach((list) =>
            list.forEach((name) => names.add(name))
          );
          Object.keys(json.aliases || {}).forEach((name) => names.add(name));

          const result = Array.from(names).filter((name) => !hidden.has(name));

          if (result.length === 0) {
            throw new Error(`no icons returned`);
          }

          ensureCacheDir();
          fs.writeFileSync(cacheFile, JSON.stringify(result));
          resolve(result);
        } catch (err) {
          if (hostIndex < API_HOSTS.length - 1) {
            fetchCollectionIcons(prefix, hostIndex + 1, useCache).then(resolve).catch(reject);
          } else {
            reject(new Error(`Failed to list collection "${prefix}": ${err.message}`));
          }
        }
      });
    }).on('error', (err) => {
      if (hostIndex < API_HOSTS.length - 1) {
        fetchCollectionIcons(prefix, hostIndex + 1, useCache).then(resolve).catch(reject);
      } else {
        reject(err);
      }
    });
  });
}

/**
 * Clear cache
 */
function clearCache() {
  if (fs.existsSync(CACHE_DIR)) {
    fs.rmSync(CACHE_DIR, { recursive: true, force: true });
    console.log('✅ [Iconify] Cache cleared');
  }
}

// Export for use in other scripts
module.exports = {
  fetchIcons,
  fetchFromAPI,
  fetchCollectionIcons,
  getFromCache,
  clearCache,
  CACHE_DIR,
};

// CLI usage
if (require.main === module) {
  const args = process.argv.slice(2);

  if (args[0] === 'clear') {
    clearCache();
  } else if (args.length > 0) {
    fetchIcons(args).then(() => {
      console.log('\n✅ Done!');
    }).catch(err => {
      console.error('\n❌ Error:', err.message);
      process.exit(1);
    });
  } else {
    console.log('Usage:');
    console.log('  node fetch-icons.js <icon1> <icon2> ...');
    console.log('  node fetch-icons.js clear');
  }
}
