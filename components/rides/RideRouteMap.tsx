"use client";

import { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { LngLatBoundsLike, StyleSpecification } from "maplibre-gl";
import { Map, MapControls, MapMarker, MapRoute, MarkerContent, useMap } from "@/components/ui/map";
import type { RideSample } from "@/lib/ride.types";
import { createRouteCursorResolver, type RideCursor } from "@/lib/rides/cursor";
import type { RideRoute } from "@/lib/rides/route";

function getMapGeometry(segments: RideRoute) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  let previousLongitude = segments[0][0][0];

  const lines = segments.map((segment) => segment.map(([longitude, latitude]): [number, number] => {
    // Keep tracks continuous when crossing the antimeridian.
    longitude += 360 * Math.round((previousLongitude - longitude) / 360);
    previousLongitude = longitude;
    west = Math.min(west, longitude);
    south = Math.min(south, latitude);
    east = Math.max(east, longitude);
    north = Math.max(north, latitude);
    return [longitude, latitude];
  }));

  const bounds: LngLatBoundsLike = [[west, south], [east, north]];
  return { lines, bounds };
}

class MapErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return <p role="status" className="text-sm text-muted-foreground">The route map could not be displayed on this device.</p>;
    }
    return this.props.children;
  }
}

// Only request same-origin tiles from an explicitly configured directory.
const tilePath = process.env.NEXT_PUBLIC_NIGHT_CITY_TILE_PATH ?? "/night-city/v1";
const tilesEnabled = tilePath && /^\/[\w-]+(?:\/[\w-]+)*$/.test(tilePath);
const nightStyle: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: "background", type: "background", paint: { "background-color": "#101c29" } }],
};
const nightStyles = { light: nightStyle, dark: nightStyle };

function NightCityTiles({ dark, onFailure }: { dark: boolean; onFailure: () => void }) {
  const { map, isLoaded } = useMap();

  // Let the local style finish loading before any potentially slow raster requests.
  useEffect(() => {
    if (!map || !isLoaded) return;
    function handleError(event: object) {
      if ("sourceId" in event && event.sourceId === "navigator") onFailure();
    }
    map.on("error", handleError);
    map.addSource("navigator", {
      type: "raster",
      tiles: [`${window.location.origin}${tilePath}/{z}/{x}/{y}.png`],
      tileSize: 256,
      bounds: [-0.1, -0.1, 0.1, 0.1],
      minzoom: 11,
      maxzoom: 19,
    });
    const firstOverlay = map.getStyle().layers.find(layer => layer.type !== "background");
    map.addLayer({ id: "streets", type: "raster", source: "navigator" }, firstOverlay?.id);
    return () => {
      map.off("error", handleError);
      if (map.getLayer("streets")) map.removeLayer("streets");
      if (map.getSource("navigator")) map.removeSource("navigator");
    };
  }, [map, isLoaded, onFailure]);

  useEffect(() => {
    if (!map || !isLoaded) return;
    map.setPaintProperty("streets", "raster-brightness-max", dark ? 0.42 : 1);
    map.setPaintProperty("streets", "raster-contrast", dark ? 0.25 : 0);
    map.setPaintProperty("streets", "raster-saturation", dark ? -0.45 : 0);
  }, [map, isLoaded, dark]);
  return null;
}

export default function RideRouteMap({ segments, nightCity, samples, cursor, onCursorChange }: { segments: RideRoute; nightCity: boolean; samples: RideSample[] | null; cursor: RideCursor | null; onCursorChange: (cursor: RideCursor | null) => void }) {
  const { lines, bounds } = useMemo(() => getMapGeometry(segments), [segments]);
  const [dark, setDark] = useState(true);
  const [failed, setFailed] = useState(false);
  const routeCursor = useMemo(
    () => samples?.length ? createRouteCursorResolver(segments, samples, nightCity) : null,
    [samples, segments, nightCity],
  );
  const cursorCoordinate = cursor && routeCursor?.coordinateAt(cursor);

  const handleFailure = useCallback(() => setFailed(true), []);
  return (
    <MapErrorBoundary>
      {nightCity && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium">Night City · CyberCycle</span>
          {tilesEnabled && !failed ? (
            <button type="button" className="min-h-11 rounded-md border px-3 hover:bg-muted"
              onClick={() => setDark(!dark)}>
              {dark ? "Show original colors" : "Show dark map"}
            </button>
          ) : (
            <span role="status" className="text-muted-foreground">
              {failed ? "Map tiles unavailable · Track only" : "Track only"}
            </span>
          )}
        </div>
      )}
      <div className="overflow-hidden rounded-lg border bg-muted" style={{ height: "clamp(18rem, 50vw, 24rem)" }}>
        <Map styles={nightCity ? nightStyles : undefined} bounds={bounds} fitBoundsOptions={{ padding: 32, maxZoom: nightCity ? 18 : 16 }} scrollZoom={false} renderWorldCopies>
          {nightCity && tilesEnabled && !failed && <NightCityTiles dark={dark} onFailure={handleFailure} />}
          <MapControls showZoom />
          {lines.map((coordinates, index) => (
            <MapRoute
              key={index}
              coordinates={coordinates}
              color={nightCity ? "#ff4e37" : "#e44d2e"}
              width={4}
              opacity={1}
              interactive={Boolean(routeCursor)}
              onMouseMove={(event) => {
                const nextCursor = routeCursor?.cursorAt(event.lngLat.lng, event.lngLat.lat);
                if (nextCursor) onCursorChange(nextCursor);
              }}
              onMouseLeave={() => onCursorChange(null)}
            />
          ))}
          {cursorCoordinate && (
            <MapMarker longitude={cursorCoordinate[0]} latitude={cursorCoordinate[1]} anchor="center">
              <MarkerContent>
                <div className="size-4 rounded-full border-2 border-white bg-primary shadow-lg" />
              </MarkerContent>
            </MapMarker>
          )}
        </Map>
      </div>
      {nightCity && tilesEnabled && (
        <div className="text-xs leading-5 text-muted-foreground">
          <p>
          © <a href="https://nightcitynavigator.com/copyright" rel="noreferrer" target="_blank" className="underline">Night City Navigator and contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/" rel="noreferrer" target="_blank" className="underline">ODbL 1.0</a> · <a href="/night-city.osm.gz" download className="underline">Map data</a>
          </p>
          <p>Game data © CD PROJEKT RED. Unofficial fan work. CD PROJEKT RED does not endorse this map.</p>
        </div>
      )}
    </MapErrorBoundary>
  );
}
