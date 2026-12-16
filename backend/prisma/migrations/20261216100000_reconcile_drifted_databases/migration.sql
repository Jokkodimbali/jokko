-- Some databases were created or altered outside the migration history and miss
-- protections that the application relies on. Every statement below is a no-op
-- on a database that is already in line.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'categories_commission_rate_range_chk') THEN
    ALTER TABLE "categories" ADD CONSTRAINT "categories_commission_rate_range_chk" CHECK (((commission_rate >= (0)::numeric) AND (commission_rate <= (100)::numeric))) NOT VALID;
    BEGIN
      ALTER TABLE "categories" VALIDATE CONSTRAINT "categories_commission_rate_range_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'categories_commission_rate_range_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'delivery_pricing_settings_price_nonnegative') THEN
    ALTER TABLE "delivery_pricing_settings" ADD CONSTRAINT "delivery_pricing_settings_price_nonnegative" CHECK ((price_per_km >= (0)::numeric)) NOT VALID;
    BEGIN
      ALTER TABLE "delivery_pricing_settings" VALIDATE CONSTRAINT "delivery_pricing_settings_price_nonnegative";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'delivery_pricing_settings_price_nonnegative: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'disputes_client_refund_percentage_range_chk') THEN
    ALTER TABLE "disputes" ADD CONSTRAINT "disputes_client_refund_percentage_range_chk" CHECK (((client_refund_percentage IS NULL) OR ((client_refund_percentage >= 0) AND (client_refund_percentage <= 100)))) NOT VALID;
    BEGIN
      ALTER TABLE "disputes" VALIDATE CONSTRAINT "disputes_client_refund_percentage_range_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'disputes_client_refund_percentage_range_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'disputes_rejected_payload_chk') THEN
    ALTER TABLE "disputes" ADD CONSTRAINT "disputes_rejected_payload_chk" CHECK ((((status = 'REJETE'::"StatutLitige") AND (rejected_at IS NOT NULL)) OR ((status <> 'REJETE'::"StatutLitige") AND (rejected_at IS NULL)))) NOT VALID;
    BEGIN
      ALTER TABLE "disputes" VALIDATE CONSTRAINT "disputes_rejected_payload_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'disputes_rejected_payload_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'disputes_resolution_payload_chk') THEN
    ALTER TABLE "disputes" ADD CONSTRAINT "disputes_resolution_payload_chk" CHECK ((((status = 'RESOLU'::"StatutLitige") AND (resolved_at IS NOT NULL) AND (resolution_decision IS NOT NULL)) OR ((status <> 'RESOLU'::"StatutLitige") AND (resolution_decision IS NULL)))) NOT VALID;
    BEGIN
      ALTER TABLE "disputes" VALIDATE CONSTRAINT "disputes_resolution_payload_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'disputes_resolution_payload_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'professional_presence_accuracy_non_negative_chk') THEN
    ALTER TABLE "professional_presence" ADD CONSTRAINT "professional_presence_accuracy_non_negative_chk" CHECK (((last_accuracy_meters IS NULL) OR (last_accuracy_meters >= (0)::numeric))) NOT VALID;
    BEGIN
      ALTER TABLE "professional_presence" VALIDATE CONSTRAINT "professional_presence_accuracy_non_negative_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'professional_presence_accuracy_non_negative_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'professional_presence_coordinates_pair_chk') THEN
    ALTER TABLE "professional_presence" ADD CONSTRAINT "professional_presence_coordinates_pair_chk" CHECK ((((last_latitude IS NULL) AND (last_longitude IS NULL)) OR ((last_latitude IS NOT NULL) AND (last_longitude IS NOT NULL)))) NOT VALID;
    BEGIN
      ALTER TABLE "professional_presence" VALIDATE CONSTRAINT "professional_presence_coordinates_pair_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'professional_presence_coordinates_pair_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'professional_presence_heading_range_chk') THEN
    ALTER TABLE "professional_presence" ADD CONSTRAINT "professional_presence_heading_range_chk" CHECK (((last_heading_degrees IS NULL) OR ((last_heading_degrees >= 0) AND (last_heading_degrees <= 360)))) NOT VALID;
    BEGIN
      ALTER TABLE "professional_presence" VALIDATE CONSTRAINT "professional_presence_heading_range_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'professional_presence_heading_range_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'professional_presence_speed_non_negative_chk') THEN
    ALTER TABLE "professional_presence" ADD CONSTRAINT "professional_presence_speed_non_negative_chk" CHECK (((last_speed_kmh IS NULL) OR (last_speed_kmh >= (0)::numeric))) NOT VALID;
    BEGIN
      ALTER TABLE "professional_presence" VALIDATE CONSTRAINT "professional_presence_speed_non_negative_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'professional_presence_speed_non_negative_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservation_tracking_points_accuracy_non_negative_chk') THEN
    ALTER TABLE "reservation_tracking_points" ADD CONSTRAINT "reservation_tracking_points_accuracy_non_negative_chk" CHECK (((accuracy_meters IS NULL) OR (accuracy_meters >= (0)::numeric))) NOT VALID;
    BEGIN
      ALTER TABLE "reservation_tracking_points" VALIDATE CONSTRAINT "reservation_tracking_points_accuracy_non_negative_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'reservation_tracking_points_accuracy_non_negative_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservation_tracking_points_heading_range_chk') THEN
    ALTER TABLE "reservation_tracking_points" ADD CONSTRAINT "reservation_tracking_points_heading_range_chk" CHECK (((heading_degrees IS NULL) OR ((heading_degrees >= 0) AND (heading_degrees <= 360)))) NOT VALID;
    BEGIN
      ALTER TABLE "reservation_tracking_points" VALIDATE CONSTRAINT "reservation_tracking_points_heading_range_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'reservation_tracking_points_heading_range_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservation_tracking_points_latitude_range_chk') THEN
    ALTER TABLE "reservation_tracking_points" ADD CONSTRAINT "reservation_tracking_points_latitude_range_chk" CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric))) NOT VALID;
    BEGIN
      ALTER TABLE "reservation_tracking_points" VALIDATE CONSTRAINT "reservation_tracking_points_latitude_range_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'reservation_tracking_points_latitude_range_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservation_tracking_points_longitude_range_chk') THEN
    ALTER TABLE "reservation_tracking_points" ADD CONSTRAINT "reservation_tracking_points_longitude_range_chk" CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric))) NOT VALID;
    BEGIN
      ALTER TABLE "reservation_tracking_points" VALIDATE CONSTRAINT "reservation_tracking_points_longitude_range_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'reservation_tracking_points_longitude_range_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservation_tracking_points_speed_non_negative_chk') THEN
    ALTER TABLE "reservation_tracking_points" ADD CONSTRAINT "reservation_tracking_points_speed_non_negative_chk" CHECK (((speed_kmh IS NULL) OR (speed_kmh >= (0)::numeric))) NOT VALID;
    BEGIN
      ALTER TABLE "reservation_tracking_points" VALIDATE CONSTRAINT "reservation_tracking_points_speed_non_negative_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'reservation_tracking_points_speed_non_negative_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservation_tracking_sessions_accuracy_non_negative_chk') THEN
    ALTER TABLE "reservation_tracking_sessions" ADD CONSTRAINT "reservation_tracking_sessions_accuracy_non_negative_chk" CHECK (((last_accuracy_meters IS NULL) OR (last_accuracy_meters >= (0)::numeric))) NOT VALID;
    BEGIN
      ALTER TABLE "reservation_tracking_sessions" VALIDATE CONSTRAINT "reservation_tracking_sessions_accuracy_non_negative_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'reservation_tracking_sessions_accuracy_non_negative_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservation_tracking_sessions_coordinates_pair_chk') THEN
    ALTER TABLE "reservation_tracking_sessions" ADD CONSTRAINT "reservation_tracking_sessions_coordinates_pair_chk" CHECK ((((last_latitude IS NULL) AND (last_longitude IS NULL)) OR ((last_latitude IS NOT NULL) AND (last_longitude IS NOT NULL)))) NOT VALID;
    BEGIN
      ALTER TABLE "reservation_tracking_sessions" VALIDATE CONSTRAINT "reservation_tracking_sessions_coordinates_pair_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'reservation_tracking_sessions_coordinates_pair_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservation_tracking_sessions_heading_range_chk') THEN
    ALTER TABLE "reservation_tracking_sessions" ADD CONSTRAINT "reservation_tracking_sessions_heading_range_chk" CHECK (((last_heading_degrees IS NULL) OR ((last_heading_degrees >= 0) AND (last_heading_degrees <= 360)))) NOT VALID;
    BEGIN
      ALTER TABLE "reservation_tracking_sessions" VALIDATE CONSTRAINT "reservation_tracking_sessions_heading_range_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'reservation_tracking_sessions_heading_range_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservation_tracking_sessions_speed_non_negative_chk') THEN
    ALTER TABLE "reservation_tracking_sessions" ADD CONSTRAINT "reservation_tracking_sessions_speed_non_negative_chk" CHECK (((last_speed_kmh IS NULL) OR (last_speed_kmh >= (0)::numeric))) NOT VALID;
    BEGIN
      ALTER TABLE "reservation_tracking_sessions" VALIDATE CONSTRAINT "reservation_tracking_sessions_speed_non_negative_chk";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'reservation_tracking_sessions_speed_non_negative_chk: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'saved_payment_methods_expiry_month_check') THEN
    ALTER TABLE "saved_payment_methods" ADD CONSTRAINT "saved_payment_methods_expiry_month_check" CHECK (((expiry_month IS NULL) OR ((expiry_month >= 1) AND (expiry_month <= 12)))) NOT VALID;
    BEGIN
      ALTER TABLE "saved_payment_methods" VALIDATE CONSTRAINT "saved_payment_methods_expiry_month_check";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'saved_payment_methods_expiry_month_check: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'saved_payment_methods_type_check') THEN
    ALTER TABLE "saved_payment_methods" ADD CONSTRAINT "saved_payment_methods_type_check" CHECK (((type)::text = ANY ((ARRAY['CARD'::character varying, 'WAVE'::character varying, 'OTHER'::character varying])::text[]))) NOT VALID;
    BEGIN
      ALTER TABLE "saved_payment_methods" VALIDATE CONSTRAINT "saved_payment_methods_type_check";
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'saved_payment_methods_type_check: legacy rows to repair, enforced for new writes only';
    END;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "conversations_booking_id_idx"
  ON "conversations" ("booking_id");

CREATE INDEX IF NOT EXISTS "professional_profiles_location_gist_idx"
  ON "professional_profiles" USING GIST ("localisation")
  WHERE "localisation" IS NOT NULL;

UPDATE "client_medical_profiles"
SET "allergies" = COALESCE("allergies", ARRAY[]::text[]),
    "medical_conditions" = COALESCE("medical_conditions", ARRAY[]::text[])
WHERE "allergies" IS NULL OR "medical_conditions" IS NULL;

ALTER TABLE "client_medical_profiles"
  ALTER COLUMN "allergies" SET NOT NULL,
  ALTER COLUMN "medical_conditions" SET NOT NULL;

-- Same change as 20260702144500, where it did not take effect.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'StatutReservation' AND e.enumlabel = 'EN_ATTENTE'
  ) THEN
    UPDATE "bookings" SET "statut" = 'CONFIRMEE', "updated_at" = NOW()
    WHERE "statut"::text = 'EN_ATTENTE';

    DROP TRIGGER IF EXISTS "bookings_prevent_schedule_overlap" ON "bookings";
    ALTER TABLE "bookings" ALTER COLUMN "statut" DROP DEFAULT;
    ALTER TYPE "StatutReservation" RENAME TO "StatutReservation_old";
    CREATE TYPE "StatutReservation" AS ENUM (
      'CONFIRMEE', 'PAYEE_SEQUESTRE', 'EN_COURS', 'TERMINEE', 'ANNULEE',
      'NO_SHOW', 'LITIGE'
    );
    ALTER TABLE "bookings" ALTER COLUMN "statut" TYPE "StatutReservation"
      USING "statut"::text::"StatutReservation";
    ALTER TABLE "bookings" ALTER COLUMN "statut" SET DEFAULT 'CONFIRMEE';
    DROP TYPE "StatutReservation_old";

    CREATE TRIGGER "bookings_prevent_schedule_overlap"
    BEFORE INSERT OR UPDATE OF "professional_id", "date_time", "duration_minutes", "statut"
    ON "bookings"
    FOR EACH ROW
    EXECUTE FUNCTION "prevent_booking_schedule_overlap"();
  END IF;
END $$;
