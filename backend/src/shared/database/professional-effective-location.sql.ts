import { Prisma } from '@prisma/client';

// Used by public professional search and profile maps. Active GPS is visible
// only after the professional has allowed sharing and only while it is fresh.
export const professionalEffectiveLocationSql = Prisma.sql`
  CASE
    WHEN active_presence.active_location_sharing_allowed = false THEN NULL
    WHEN active_presence.last_position_at >= NOW() - INTERVAL '15 minutes'
      AND active_presence.last_accuracy_meters <= 500
      AND active_presence.last_latitude IS NOT NULL
      AND active_presence.last_longitude IS NOT NULL
      AND active_presence.active_location_sharing_allowed = true
    THEN ST_SetSRID(
      ST_MakePoint(active_presence.last_longitude::float8, active_presence.last_latitude::float8),
      4326
    )::geography
    ELSE NULL
  END
`;
