import type { MapPoint } from '../../../shared/maps/map.models';
import { distanceMeters, mixPoints, offsetPoint } from '../../../shared/maps/map-geometry';
import { isWrongWay, type RoutePath } from './route-path';

/** Below this, a vehicle is considered stopped. */
export const STANDING_SPEED_KMH = 3;
/** Farther than this, a position does not belong to the road. */
export const MAX_ROAD_DISTANCE_METERS = 35;
/** Slower than this, a vehicle may stop at any moment: nothing is predicted. */
const PREDICTION_SPEED_KMH = 15;
const MAX_LEAD_METERS = 60;
const MAX_LEAD_MS = 2_000;
/** After such a gap, the real position is joined quickly. */
const SILENCE_MS = 4_000;
const CATCH_UP_MS = 600;
const MIN_GLIDE_MS = 300;
/** Never guess a position for longer than this. */
const MAX_COASTING_MS = 30_000;
/** Only a real position can reach the end of the itinerary. */
const UNCONFIRMED_END_METERS = 30;
const JUMP_METERS = 250;
/** Going back further in time than this means the clock was set. */
const CLOCK_CHANGE_MS = 60_000;

export type VehicleSample = {
  /** Time of the GPS fix, in milliseconds; null when unknown. */
  at: number | null;
  position: MapPoint;
  /** Metres along the itinerary when the vehicle is on it, null beside it. */
  progress: number | null;
  speedKmh: number;
  heading: number | null;
  /** False while the way it goes is unknown: only real positions are shown. */
  predict: boolean;
};

export type VehicleFrame = {
  position: MapPoint;
  /** Metres along the itinerary, null when it is not near. */
  progress: number | null;
  /** More frames will differ from this one. */
  moving: boolean;
};

/** A place along the road, and how far beside it. */
type RoadPlace = { progress: number; beside: MapPoint };

type Leg = {
  startedAt: number;
  duration: number;
  from: MapPoint;
  to: MapPoint;
  road: { route: RoutePath; from: RoadPlace; to: RoadPlace } | null;
  /** Speed kept along the road until the next fix, in metres per second. */
  coasting: number;
  /** Farthest place the coasting may reach. */
  limit: number;
};

const NOWHERE: MapPoint = { lat: 0, lng: 0 };

/** 1 along the road, -1 when the vehicle drives it the other way. */
function wayAlong(route: RoutePath | null, { progress, heading }: VehicleSample): 1 | -1 {
  const road = progress === null || !route ? null : route.headingAt(progress);
  return road !== null && heading !== null && isWrongWay(road, heading) ? -1 : 1;
}

/**
 * Where a vehicle is between two GPS fixes. Fixes come about once a second,
 * late and slightly off: showing them as they are makes the vehicle jump. It
 * glides along the road instead, towards where it will be at the next fix, and
 * keeps going at its last speed when the next one does not come (tunnel, dead
 * zone), as navigation apps do.
 */
export class VehicleMotion {
  private leg: Leg | null = null;
  private last: VehicleSample | null = null;
  private route: RoutePath | null = null;
  private lead = 0;
  /** Usual delay between a fix and its reception, whatever both clocks say. */
  private latency = Number.POSITIVE_INFINITY;

  accept(sample: VehicleSample, route: RoutePath | null, now: number): void {
    const previous = this.last;
    const shown = this.at(now);
    if (
      previous &&
      route === this.route &&
      sample.at === previous.at &&
      sample.predict === previous.predict &&
      distanceMeters(sample.position, previous.position) < 0.5
    )
      return;
    const interval =
      sample.at === null || !previous || previous.at === null ? null : sample.at - previous.at;
    // Two sources (live and refresh) may deliver the same trip out of order.
    if (interval !== null && interval < 0 && interval > -CLOCK_CHANGE_MS) return;
    const lateness = this.latenessOf(sample, now);
    this.last = sample;
    this.route = route;
    if (
      !shown ||
      interval === null ||
      interval < 0 ||
      distanceMeters(shown.position, sample.position) > JUMP_METERS
    ) {
      this.place(sample.position, sample.progress);
      return;
    }

    const silent = interval > SILENCE_MS;
    const duration = silent ? CATCH_UP_MS : Math.max(MIN_GLIDE_MS, interval || this.legEnd() - now);
    const speed = sample.speedKmh / 3.6;
    const predicting = sample.predict && sample.speedKmh >= PREDICTION_SPEED_KMH;
    const lead =
      predicting && !silent
        ? Math.min(
            MAX_LEAD_METERS,
            (speed * Math.min(MAX_LEAD_MS, Math.max(0, duration + lateness))) / 1_000,
          )
        : 0;
    this.leg = this.legTowards(sample, route, shown, lead, duration, now);
    // The wrong way does not last: the vehicle may turn around at any moment.
    if (predicting && sample.progress !== null && wayAlong(route, sample) === 1)
      this.leg.coasting = speed;
    this.lead = lead;
  }

  /** Shows a position as it is, without any motion. */
  place(position: MapPoint, progress: number | null): void {
    this.lead = 0;
    this.leg = {
      startedAt: 0,
      duration: 0,
      from: position,
      to: position,
      road:
        progress !== null && this.route
          ? {
              route: this.route,
              from: { progress, beside: NOWHERE },
              to: { progress, beside: NOWHERE },
            }
          : null,
      coasting: 0,
      limit: progress ?? 0,
    };
  }

  at(now: number): VehicleFrame | null {
    const leg = this.leg;
    if (!leg) return null;
    const elapsed = now - leg.startedAt;
    const fraction = leg.duration ? Math.max(0, Math.min(1, elapsed / leg.duration)) : 1;
    const gliding = fraction < 1;
    if (!leg.road)
      return { position: mixPoints(leg.from, leg.to, fraction), progress: null, moving: gliding };

    const { route, from, to } = leg.road;
    const coasted =
      (leg.coasting * Math.max(0, Math.min(MAX_COASTING_MS, elapsed - leg.duration))) / 1_000;
    const progress = Math.min(
      from.progress + (to.progress - from.progress) * fraction + coasted,
      Math.max(leg.limit, to.progress),
    );
    const road = route.pointAt(progress);
    const beside = mixPoints(from.beside, to.beside, fraction);
    return {
      position: { lat: road.lat + beside.lat, lng: road.lng + beside.lng },
      progress,
      moving:
        gliding ||
        (leg.coasting > 0 && progress < leg.limit && elapsed - leg.duration < MAX_COASTING_MS),
    };
  }

  reset(): void {
    this.leg = null;
    this.last = null;
    this.route = null;
    this.lead = 0;
    this.latency = Number.POSITIVE_INFINITY;
  }

  private legEnd(): number {
    return this.leg ? this.leg.startedAt + this.leg.duration : 0;
  }

  /** How much later than usual this fix was received. */
  private latenessOf(sample: VehicleSample, now: number): number {
    if (sample.at === null) return 0;
    const delay = now - sample.at;
    // Creeps up, so that a clock being set does not fool it for ever.
    this.latency = Math.min(this.latency + 20, delay);
    return delay - this.latency;
  }

  private legTowards(
    sample: VehicleSample,
    route: RoutePath | null,
    shown: VehicleFrame,
    lead: number,
    duration: number,
    now: number,
  ): Leg {
    const limit = route ? Math.max(sample.progress ?? 0, route.length - UNCONFIRMED_END_METERS) : 0;
    const leg: Leg = {
      startedAt: now,
      duration,
      from: shown.position,
      to: sample.position,
      road: null,
      coasting: 0,
      limit,
    };
    if (sample.progress === null && lead && sample.heading !== null)
      leg.to = offsetPoint(sample.position, sample.heading, lead);
    if (!route) return leg;

    const way = wayAlong(route, sample);
    const from = this.placeOnRoad(route, shown.position, sample.progress);
    const to =
      sample.progress === null
        ? this.placeOnRoad(route, leg.to, from?.progress ?? null)
        : {
            progress: Math.max(0, Math.min(limit, sample.progress + lead * way)),
            beside: NOWHERE,
          };
    if (!from || !to) return leg;
    const back = (from.progress - to.progress) * way;
    // Braking or GPS noise: wait for the vehicle rather than show it going back.
    if (
      sample.progress !== null &&
      sample.speedKmh >= STANDING_SPEED_KMH &&
      back > 0 &&
      back < Math.max(20, this.lead + 10)
    )
      to.progress = from.progress;
    // The road between both places must be about as long as the way itself:
    // otherwise the vehicle took another one.
    const straight = distanceMeters(shown.position, route.pointAt(to.progress));
    if (Math.abs(to.progress - from.progress) > straight * 1.8 + 40) {
      if (sample.progress !== null) leg.to = route.pointAt(to.progress);
      return leg;
    }
    leg.road = { route, from, to };
    return leg;
  }

  private placeOnRoad(route: RoutePath, position: MapPoint, near: number | null): RoadPlace | null {
    const place = route.project(position, near);
    if (!place || place.distance > MAX_ROAD_DISTANCE_METERS) return null;
    const road = route.pointAt(place.progress);
    return {
      progress: place.progress,
      beside: { lat: position.lat - road.lat, lng: position.lng - road.lng },
    };
  }
}
