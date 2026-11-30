/* Site configuration.
   mapboxToken: public Mapbox token (pk.…). Restrict it to your site's URL in your Mapbox account
   (Account → Tokens → URL restrictions). Without a reachable token the map falls back to an
   offline preview with low-resolution imagery and no 3D terrain. */
window.GLOF_CONFIG = {
  // Mapbox tileset ID of glaciers_rgi7_global.mbtiles once uploaded (e.g. "mapfean3.abc123"). Leave empty to use
  // the lighter per-region GeoJSON files in data/glaciers/ (named glaciers and glaciers beside GLOF lakes only).
  glacierTileset: "mapfean3.xceg0y",
  mapboxToken: "pk.eyJ1IjoibWFwZmVhbjMiLCJhIjoiY21tNHk1ejM3MDA5eDJvcjBjYjRieHYxeCJ9.zwOkVlqDi4ugAuo7kfqvRg",
};
