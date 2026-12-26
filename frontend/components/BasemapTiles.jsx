// @ts-check
"use client";
/**
 * Module:   BasemapTiles
 * Purpose:  The background layer of a react-leaflet map: our own tiles, and
 *           OpenStreetMap's when ours do not load. Also the map's role and name for
 *           screen readers, because every react-leaflet map renders this.
 * Does NOT: serve /map, which builds its map with plain Leaflet
 *           (MapComponent.jsx, same lib/basemap.js).
 * History:  MEH-953 (creation).
 */
import { useEffect, useMemo, useState } from "react";
import { TileLayer, useMap } from "react-leaflet";
import { useLocale, useTranslations } from "next-intl";
import { OSM_BASEMAP, basemapWatch, nameMap, ownBasemap } from "@/lib/basemap";

export default function BasemapTiles() {
  const locale = useLocale();
  const map = useMap();
  const name = useTranslations("nav")("map");
  useEffect(() => nameMap(map, name), [map, name]);
  const [failed, setFailed] = useState(false);
  const own = useMemo(() => ownBasemap(locale), [locale]);
  const watch = useMemo(() => basemapWatch(() => setFailed(true)), []);
  // The keys make the switch a new layer: Leaflet reads most options once.
  if (failed) return <TileLayer key="osm" url={OSM_BASEMAP.url} {...OSM_BASEMAP.options} />;
  return <TileLayer key={own.url} url={own.url} {...own.options} eventHandlers={watch} />;
}
