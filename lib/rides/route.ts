import { decodeFitActivity } from "@/lib/parseFit";
import { getGpxTrackElements } from "@/lib/parseGpx";
import type { RideSource } from "@/lib/rides/types";

type RoutePoint = [longitude: number, latitude: number];
export type RideRoute = RoutePoint[][];

export interface RecordedRoute {
  segments: RideRoute;
  nightCity: boolean;
}

function appendPoint(segment: RoutePoint[], longitude: number, latitude: number) {
  if (!Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
      !Number.isFinite(latitude) || Math.abs(latitude) > 90) {
    return;
  }

  const previous = segment.at(-1);
  if (previous?.[0] !== longitude || previous[1] !== latitude) {
    segment.push([longitude, latitude]);
  }
}

export async function readRideRoute(file: File, source: RideSource): Promise<RecordedRoute> {
  const segments: RideRoute = [];

  let nightCity = false;
  if (source === "fit") {
    const { recordMesgs = [], fileIdMesgs, sessionMesgs } = decodeFitActivity(await file.arrayBuffer());
    const session = sessionMesgs?.[0];
    nightCity = fileIdMesgs?.[0]?.productName === "CyberCycle"
      && session?.sport === "cycling" && session.subSport === "virtualActivity";
    const degreesPerSemicircle = 180 / 2 ** 31;
    let segment: RoutePoint[] = [];
    segments.push(segment);
    for (const record of recordMesgs) {
      const { positionLong, positionLat } = record;
      if (positionLong == null || positionLat == null ||
          positionLong === 0x7fffffff || positionLat === 0x7fffffff) {
        if (nightCity && segment.length) {
          segment = [];
          segments.push(segment);
        }
        continue;
      }
      appendPoint(
        segment,
        positionLong * degreesPerSemicircle,
        positionLat * degreesPerSemicircle,
      );
    }
  } else {
    let parent: Element | null = null;
    let segment: RoutePoint[] = [];
    for (const point of getGpxTrackElements(await file.text())) {
      if (point.parentElement !== parent) {
        parent = point.parentElement;
        segment = [];
        segments.push(segment);
      }
      const longitude = point.getAttribute("lon");
      const latitude = point.getAttribute("lat");
      if (longitude?.trim() && latitude?.trim()) {
        appendPoint(segment, Number(longitude), Number(latitude));
      }
    }
  }

  return { segments: segments.filter((segment) => segment.length >= 2), nightCity };
}
