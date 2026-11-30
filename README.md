# Glacial Lake Database: dashboard

A redesign of http://glofs.geoecology.uni-potsdam.de built on the Alaska Glacial Lake Flood Dashboard
design system: the same navy/cyan tokens, pill navigation, layers panel with switches, search bar, reset view,
Mapbox satellite globe with 3D terrain, and the tilt and rotate sliders. It's a static site with no build step.

## Pages (hash routes)

| Route | What it shows |
| --- | --- |
| `#map` | 3D satellite globe. One dot per lake, coloured by dam type and sized by number of outbursts, with a red ring for reported impacts. Layers and filters panel, search, live counts, basemaps, globe and terrain toggles, glacier outlines, tilt/rotate sliders, and a lat/lon/elevation readout |
| `#lake-<n>` | Opens a lake record: stats, outburst timeline, every event with volumes, discharge, lake areas, impacts and reference |
| `#trends` | Headline findings computed from the active filters, outbursts per decade, regions, countries, Qp against V0, deadliest outbursts, failure mechanisms |
| `#data` | Sortable, searchable table of all events, with CSV copy and download of the filtered rows |
| `#about` | Description, citations, coordinators, glossary of key fields and units |
| `#versions` | Releases 1.0 to 4.2 with download buttons (files in `downloads/`) |

Filters (dam type, years, RGI region, reported impacts) are shared by the map, trends and table.

## Run locally

```bash
cd global-glof-database
python3 -m http.server 8000   # then open http://localhost:8000
```

Opening index.html straight from disk won't work, because the page has to fetch its data files.
To deploy, upload the folder to any static host (GitHub Pages, S3, the university web server).

## Releasing an update

Browsers cache files on GitHub Pages for up to 10 minutes. When you change `app.js`, `app.css` or `config.js`, also
bump the `?v=` value on their tags in `index.html` (for example `?v=2026-12-01`), so visitors never get a new page
with an old script.

## Data

- `data/lakes.json`, `data/events.json`, `data/refs.json`: built from `glofdatabase_v4-2.ods` by
  `build_data.py`. That script drops the two header rows on each sheet (field description and units),
  takes the region from the sheet name, groups events into lakes by location and lake name, normalises
  dam types and mechanisms, and de-duplicates references.
  It produces 6,263 events at 1,175 lakes. The 24 rows without coordinates are left out.
- `data/glofdatabase_v4.2.csv`: all 58 fields from every sheet, in a single CSV.
- `data/countries.geojson`, `borders.geojson`: Natural Earth 1:50m country outlines (world-atlas).
- Map: Mapbox GL JS 3 (`vendor/mapbox-gl.js`) with `satellite-streets-v12`, `outdoors-v12` and `dark-v11`, plus
  `mapbox-terrain-dem-v1` for 3D terrain and the elevation readout. Set the token in `config.js`, and restrict it
  to your site's URL in your Mapbox account.
- Without a reachable token (offline, or inside a sandboxed preview) the map falls back to MapLibre
  (`vendor/maplibre-gl.js`) with a bundled low-resolution NASA Blue Marble image (`data/bluemarble-mercator.jpg`).
  It still has the globe and tilt/rotate, but no terrain and no elevation.
- Glaciers: `data/glaciers/index.json` lists one GeoJSON file per RGI 7.0 region (0–3 MB each, 22 MB in total),
  and each file loads when its region is in view (zoom 3.5+). Hover a glacier to see its name card and dashed
  outline, exactly as on the Alaska map, and switch on "All glacier outlines" to show every outline.
  - Included: every glacier with a real name in RGI 7.0. Inventory codes, "S/N" and bare numbers are dropped, and
    ALL-CAPS names are re-cased. Also included: every glacier of 0.5 km² or more within 3 km of a GLOF lake,
    named after the GLOF database's glacier, or shown as "Unnamed glacier" with its RGI ID.
  - Region 01 (Alaska) comes from the Alaska dashboard's named-glacier file. Region 08 (Scandinavia) is included.
  - RGI 7.0 has few names in Greenland, Iceland and New Zealand, so those regions show fewer glaciers.
  - To rebuild or add a region: `python3 build_glaciers.py path/to/rgi/folder`. Zips and unzipped folders both work.
  - All 248,022 glaciers: `../rgi7-mbtiles/glaciers_rgi7_global.mbtiles`. Upload it to Mapbox as a tileset and put
    its ID in `glacierTileset` in `config.js`. The map then uses it instead of the GeoJSON files.

To update after a new release:
`python3 build_data.py path/to/glofdatabase_vX.ods data`, then edit the `VERSIONS` list in `app.js`.
