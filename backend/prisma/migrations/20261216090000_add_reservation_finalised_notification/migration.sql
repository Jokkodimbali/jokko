-- The application and schema.prisma use this notification type, but no
-- migration ever added it to the database enum.
ALTER TYPE "TypeNotification" ADD VALUE IF NOT EXISTS 'RESERVATION_FINALISEE';
