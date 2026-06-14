#!/usr/bin/env node
/**
 * Build NC county adjacency JSON from Census county_adjacency.txt
 * Source: https://www2.census.gov/geo/docs/reference/county_adjacency.txt
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const srcPath = process.argv[2] || path.join(root, 'data', 'reference', 'census-county_adjacency.txt');
const outPath = path.join(root, 'data', 'nc-county-adjacency.json');

if (!fs.existsSync(srcPath)) {
  console.error(`Missing ${srcPath}`);
  console.error('Download: curl -o data/reference/census-county_adjacency.txt https://www2.census.gov/geo/docs/reference/county_adjacency.txt');
  process.exit(1);
}

function countyKey(name) {
  return name.replace(/ County, NC$/i, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

const text = fs.readFileSync(srcPath, 'utf8');
const lines = text.split(/\r?\n/);
const byFips = {};
const nameToFips = {};
let currentFips = null;

for (const line of lines) {
  if (!line.includes('County, NC')) continue;
  const parts = line.split('\t').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) continue;

  if (line.startsWith('"')) {
    const name = parts[0].replace(/^"|"$/g, '');
    const fips = parts[1];
    if (!fips?.startsWith('37')) continue;
    currentFips = fips;
    byFips[fips] = byFips[fips] || new Set();
    nameToFips[countyKey(name)] = fips;
    continue;
  }

  if (currentFips && parts.length >= 2) {
    const neighborFips = parts[parts.length - 1];
    if (neighborFips.startsWith('37')) {
      byFips[currentFips].add(neighborFips);
      byFips[neighborFips] = byFips[neighborFips] || new Set();
      byFips[neighborFips].add(currentFips);
    }
  }
}

const adjacency = {};
for (const [fips, neighbors] of Object.entries(byFips)) {
  adjacency[fips] = [...neighbors].sort();
}

const payload = {
  state: 'NC',
  source: 'https://www2.census.gov/geo/docs/reference/county_adjacency.txt',
  generatedAt: new Date().toISOString(),
  countyCount: Object.keys(adjacency).length,
  nameToFips,
  adjacency,
};

fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
console.log(`Wrote ${outPath} (${payload.countyCount} counties)`);