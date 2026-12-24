import type { MapPoint } from '../../../shared/maps/map.models';
import type { MapLine, MapMarker, MapSurface } from '../../../shared/maps/map-surface';
import { distanceMeters, metersPerPixel } from '../../../shared/maps/map-geometry';
import { RoutePath } from './route-path';
import type { TrackingMapRoute } from './tracking-map.models';
import { MAX_ROAD_DISTANCE_METERS } from './vehicle-motion';

const CHOSEN = { color: '#8b572c', opacity: 0.95 };
const OTHER = { color: '#86a3bf', opacity: 0.7, weight: 4 };
const LINK = { color: '#64748b', opacity: 0.72, weight: 4 };
/** The line is shortened when the vehicle has moved by this many pixels. */
const CUT_PIXELS = 3;
/** Farther than this from another way, its fork is behind. */
const FORK_METERS = 30;
/** A shorter link is hidden by the markers; a longer one means another place. */
const LINK_METERS = { from: 12, to: 500 };
/** After these metres on the itinerary, the vehicle has joined it. */
const JOINED_METERS = 5;
const SHOWN_MANEUVERS = 12;

export type RouteView = {
  routes: readonly TrackingMapRoute[];
  /** The chosen itinerary: another object when it changes. */
  path: RoutePath | null;
  destination: MapPoint | null;
  /** Shows the other ways, for the person who may take them. */
  alternatives: boolean;
  maneuvers: boolean;
};

type Maneuver = { progress: number; position: MapPoint; instruction: string };

/** Everything drawn for an itinerary; what the vehicle has driven is erased. */
export class RouteLayer {
  private view: RouteView | null = null;
  private chosen: MapLine | null = null;
  private others: { path: RoutePath; progress: number | null; line: MapLine }[] = [];
  private link: MapLine | null = null;
  private endLink: MapLine | null = null;
  private maneuvers: Maneuver[] = [];
  private readonly dots = new Map<Maneuver, MapMarker>();
  /** Metres erased from the start. */
  private cutAt = 0;
  private joined = false;
  private zoom = 17;

  constructor(
    private readonly surface: MapSurface,
    private readonly onRouteSelected: (id: string) => void,
  ) {}

  show(view: RouteView): void {
    if (this.view && sameView(this.view, view)) return;
    this.clear();
    this.view = view;
    const { path, destination } = view;
    if (view.alternatives)
      this.others = view.routes.filter(isOther).map((route) => this.draw(route));
    if (!path) return;
    this.chosen = this.surface.addLine({ ...CHOSEN, path: path.points, weight: this.weight() });
    const end = path.points.at(-1)!;
    if (destination && isLinkable(distanceMeters(end, destination)))
      this.endLink = this.surface.addLine({ ...LINK, path: [end, destination] });
    if (view.maneuvers) this.maneuvers = maneuversOn(path, view.routes);
  }

  /**
   * Shows what is left once the vehicle is at `position`. `progress` is the last
   * known place on the itinerary, null before it is reached.
   */
  advance(position: MapPoint, progress: number | null, linked: boolean): void {
    const path = this.view?.path;
    if (!path) return;
    if (progress !== null && progress >= JOINED_METERS) this.joined = true;
    this.linkTo(path.points[0], position, linked && !this.joined);
    this.showManeuvers(progress ?? 0, path.length);
    if (progress === null) return;
    const pixel = metersPerPixel(position.lat, this.zoom);
    if (Math.abs(progress - this.cutAt) < CUT_PIXELS * pixel) return;
    this.cutAt = progress;
    this.chosen?.setPath(path.after(progress));
    const aside = distanceMeters(position, path.pointAt(progress));
    this.others = this.others.filter((other) => {
      const place = other.path.project(position, other.progress);
      if (!place || place.distance > aside + FORK_METERS) {
        other.line.remove();
        return false;
      }
      other.progress = place.progress;
      other.line.setPath(other.path.after(place.progress));
      return true;
    });
  }

  /** Metres to the next manoeuvre, null after the last one. */
  nextManeuver(progress: number): number | null {
    const next = this.maneuvers.find((maneuver) => maneuver.progress > progress + JOINED_METERS);
    return next ? next.progress - progress : null;
  }

  setZoom(zoom: number): void {
    this.zoom = zoom;
    this.chosen?.setWeight(this.weight());
  }

  clear(): void {
    for (const line of [this.chosen, this.link, this.endLink]) line?.remove();
    for (const { line } of this.others) line.remove();
    for (const dot of this.dots.values()) dot.remove();
    this.chosen = null;
    this.link = null;
    this.endLink = null;
    this.others = [];
    this.maneuvers = [];
    this.dots.clear();
    this.view = null;
    this.cutAt = 0;
    this.joined = false;
  }

  private draw(route: TrackingMapRoute): RouteLayer['others'][number] {
    return {
      path: new RoutePath(route.coordinates),
      progress: null,
      line: this.surface.addLine({
        ...OTHER,
        path: route.coordinates,
        onClick: () => this.onRouteSelected(route.id),
      }),
    };
  }

  /** Links a vehicle that waits in a yard to the road where the itinerary starts. */
  private linkTo(start: MapPoint, position: MapPoint, wanted: boolean): void {
    if (!wanted || !isLinkable(distanceMeters(position, start))) {
      this.link?.remove();
      this.link = null;
      return;
    }
    const path = [position, start];
    if (this.link) this.link.setPath(path);
    else this.link = this.surface.addLine({ ...LINK, path });
  }

  private showManeuvers(progress: number, length: number): void {
    const next = this.maneuvers
      .filter((maneuver) => maneuver.progress > progress + 2 && maneuver.progress < length - 5)
      .slice(0, SHOWN_MANEUVERS);
    if (next.length === this.dots.size && next.every((maneuver) => this.dots.has(maneuver))) return;
    for (const [maneuver, dot] of this.dots) {
      if (next.includes(maneuver)) continue;
      dot.remove();
      this.dots.delete(maneuver);
    }
    for (const maneuver of next) {
      if (this.dots.has(maneuver)) continue;
      const content = document.createElement('div');
      content.className = 'jokko-tracking-maneuver';
      content.style.cssText = `width:10px;height:10px;box-sizing:border-box;border:2px solid #fff;border-radius:50%;background:${CHOSEN.color};box-shadow:0 1px 3px rgba(15,23,42,.35);`;
      this.dots.set(
        maneuver,
        this.surface.addMarker({
          position: maneuver.position,
          content,
          anchor: 'center',
          title: maneuver.instruction,
          zIndex: 1,
        }),
      );
    }
  }

  private weight(): number {
    return Math.max(7, Math.min(16, 7 + (this.zoom - 17) * 3));
  }
}

function isOther(route: TrackingMapRoute): boolean {
  return !route.selected && route.coordinates.length > 1;
}

function isLinkable(meters: number): boolean {
  return meters >= LINK_METERS.from && meters <= LINK_METERS.to;
}

function maneuversOn(path: RoutePath, routes: readonly TrackingMapRoute[]): Maneuver[] {
  const steps = routes.find(({ selected }) => selected)?.navigationSteps ?? [];
  const maneuvers: Maneuver[] = [];
  for (const { start, instruction } of steps) {
    const place = start && path.project(start, maneuvers.at(-1)?.progress ?? 0);
    if (!place || place.distance > MAX_ROAD_DISTANCE_METERS) continue;
    maneuvers.push({ progress: place.progress, position: start, instruction });
  }
  return maneuvers.sort((a, b) => a.progress - b.progress);
}

function sameView(a: RouteView, b: RouteView): boolean {
  return (
    a.path === b.path &&
    a.alternatives === b.alternatives &&
    a.maneuvers === b.maneuvers &&
    a.destination?.lat === b.destination?.lat &&
    a.destination?.lng === b.destination?.lng &&
    a.routes.length === b.routes.length &&
    a.routes.every((route, index) => sameRoute(route, b.routes[index]))
  );
}

function sameRoute(a: TrackingMapRoute, b: TrackingMapRoute): boolean {
  const steps = b.navigationSteps ?? [];
  return (
    a.id === b.id &&
    a.selected === b.selected &&
    samePath(a.coordinates, b.coordinates) &&
    (a.navigationSteps ?? []).length === steps.length &&
    (a.navigationSteps ?? []).every(
      ({ start, instruction }, index) =>
        instruction === steps[index].instruction &&
        start?.lat === steps[index].start?.lat &&
        start?.lng === steps[index].start?.lng,
    )
  );
}

export function samePath(a: readonly MapPoint[], b: readonly MapPoint[]): boolean {
  return (
    a === b ||
    (a.length === b.length &&
      a.every(({ lat, lng }, index) => lat === b[index].lat && lng === b[index].lng))
  );
}
