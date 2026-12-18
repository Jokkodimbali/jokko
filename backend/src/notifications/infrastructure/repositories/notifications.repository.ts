import { Injectable } from '@nestjs/common';
import { Prisma, TypeNotification } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  type NotificationMetadata,
  type NotificationType,
  type NotificationView,
} from '../../domain/entities/notification.entity';
import {
  type CreateNotificationInput,
  type DeliveryOfferView,
  type ListUserNotificationsQuery,
  type NotificationsRepositoryPort,
  type ReservationNotificationServiceContext,
} from '../../application/ports/notifications-repository.port';

const PRISMA_NOTIFICATION_TYPE_BY_DOMAIN: Record<
  NotificationType,
  TypeNotification
> = {
  NOUVELLE_RESERVATION: TypeNotification.NOUVELLE_RESERVATION,
  RESERVATION_CONFIRMEE: TypeNotification.RESERVATION_CONFIRMEE,
  RESERVATION_ANNULEE: TypeNotification.RESERVATION_ANNULEE,
  PAIEMENT_CONFIRME: TypeNotification.PAIEMENT_CONFIRME,
  AJUSTEMENT_PRIX_PROPOSE: TypeNotification.AJUSTEMENT_PRIX_PROPOSE,
  AJUSTEMENT_PRIX_ACCEPTE: TypeNotification.AJUSTEMENT_PRIX_ACCEPTE,
  AJUSTEMENT_PRIX_REFUSE: TypeNotification.AJUSTEMENT_PRIX_REFUSE,
  PRESTATAIRE_EN_ROUTE: TypeNotification.PRESTATAIRE_EN_ROUTE,
  PAIEMENT_LIBERE: TypeNotification.PAIEMENT_LIBERE,
  RETRAIT_EFFECTUE: TypeNotification.RETRAIT_EFFECTUE,
  NOUVEAU_MESSAGE: TypeNotification.NOUVEAU_MESSAGE,
  KYC_APPROUVEE: TypeNotification.KYC_APPROUVEE,
  KYC_REJETEE: TypeNotification.KYC_REJETEE,
  LITIGE_OUVERT: TypeNotification.LITIGE_OUVERT,
  LITIGE_RESOLU: TypeNotification.LITIGE_RESOLU,
  RESERVATION_FINALISEE: TypeNotification.RESERVATION_FINALISEE,
  ANNONCE_ADMIN: TypeNotification.ANNONCE_ADMIN,
  APPEL_ENTRANT: TypeNotification.APPEL_ENTRANT,
  APPEL_MANQUE: TypeNotification.APPEL_MANQUE,
  ORDONNANCE_RECUE: TypeNotification.ORDONNANCE_RECUE,
  ORDONNANCE_MISE_A_JOUR: TypeNotification.ORDONNANCE_MISE_A_JOUR,
};

type PrismaNotification = {
  id: string;
  utilisateurId: string;
  type: TypeNotification;
  titre: string;
  corps: string;
  donnees: Prisma.JsonValue | null;
  estLue: boolean;
  creeLe: Date;
};

@Injectable()
export class NotificationsRepository implements NotificationsRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateNotificationInput): Promise<NotificationView> {
    const notification = await this.prisma.notification.create({
      data: {
        utilisateurId: input.userId,
        type: this.toPrismaType(input.type),
        titre: input.title,
        corps: input.body,
        donnees: this.toPrismaJson(input.data),
      },
    });

    return this.toView(notification);
  }

  async createMany(
    inputs: CreateNotificationInput[],
  ): Promise<NotificationView[]> {
    if (inputs.length === 0) {
      return [];
    }

    const notifications = await this.prisma.notification.createManyAndReturn({
      data: inputs.map((input) => ({
        utilisateurId: input.userId,
        type: this.toPrismaType(input.type),
        titre: input.title,
        corps: input.body,
        donnees: this.toPrismaJson(input.data),
      })),
    });

    return notifications.map((notification) => this.toView(notification));
  }

  async resolveReservationNotificationServiceContext(
    reservationId: string,
  ): Promise<ReservationNotificationServiceContext | null> {
    const reservation = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      select: {
        service: { select: { nom: true } },
        commandePharmacieLivraison: { select: { id: true } },
        commandeMaterielLivraison: { select: { id: true } },
      },
    });

    if (!reservation) {
      return null;
    }
    if (reservation.commandePharmacieLivraison) {
      return {
        sourceServiceName: reservation.service.nom,
        displayServiceName: 'Livraison de médicaments',
      };
    }
    if (reservation.commandeMaterielLivraison) {
      return {
        sourceServiceName: reservation.service.nom,
        displayServiceName: 'Livraison de matériel',
      };
    }
    return null;
  }

  async markAllAsReadForUser(userId: string): Promise<number> {
    const result = await this.prisma.notification.updateMany({
      where: {
        utilisateurId: userId,
        estLue: false,
      },
      data: { estLue: true },
    });

    return result.count;
  }

  async listDeliveryOffers(userId: string): Promise<DeliveryOfferView[]> {
    // Query the order's current state, so disconnected clients cannot restore a claimed offer.
    return this.prisma.$queryRaw<DeliveryOfferView[]>(Prisma.sql`
      SELECT n.id, COALESCE(po.id, mo.id)::text AS "orderId",
        CASE WHEN po.id IS NOT NULL THEN 'PHARMACY' ELSE 'MATERIAL' END AS kind,
        COALESCE(store.company_name, merchant.name) AS "storeName",
        merchant.avatar_url AS "avatarUrl", COALESCE(merchant.address, store.city) AS address,
        ST_Y(store.localisation::geometry) AS latitude,
        ST_X(store.localisation::geometry) AS longitude,
        ST_Distance(COALESCE(
          CASE WHEN presence.last_position_at >= NOW() - INTERVAL '15 minutes'
            AND presence.last_latitude IS NOT NULL AND presence.last_longitude IS NOT NULL
            THEN ST_SetSRID(ST_MakePoint(presence.last_longitude::float8, presence.last_latitude::float8), 4326)::geography END,
          courier.localisation), store.localisation) / 1000 AS "distanceKm",
        n.created_at AS "createdAt"
      FROM notifications n
      LEFT JOIN pharmacy_orders po ON po.id::text = n.data->>'pharmacyOrderId'
      LEFT JOIN material_orders mo ON mo.id::text = n.data->>'materialOrderId'
      JOIN professional_profiles store ON store.id = COALESCE(po.pharmacy_id, mo.hardware_store_id)
      JOIN users merchant ON merchant.id = store.user_id
      JOIN professional_profiles courier ON courier.user_id = n.user_id
      LEFT JOIN professional_presence presence ON presence.professional_id = courier.id
      WHERE n.user_id = ${userId}::uuid
        AND (n.data->>'persistentDeliveryOffer' = 'true' OR n.data->>'route' LIKE '%/delivery-offer')
        AND COALESCE(n.data->>'deliveryOfferDeclined', 'false') <> 'true'
        AND COALESCE(n.data->>'deliveryOfferResolved', 'false') <> 'true'
        AND ((po.statut::text = 'EN_ATTENTE_TRANSPORTEUR' AND po.delivery_requested = true AND po.delivery_booking_id IS NULL)
          OR (mo.statut::text = 'EN_ATTENTE_TRANSPORTEUR' AND mo.delivery_requested = true AND mo.delivery_booking_id IS NULL))
      ORDER BY n.created_at DESC, n.id DESC LIMIT 50
    `);
  }

  async declineDeliveryOffer(
    userId: string,
    notificationId: string,
  ): Promise<boolean> {
    const count = await this.prisma.$executeRaw(Prisma.sql`
      UPDATE notifications SET data = COALESCE(data, '{}'::jsonb) || '{"deliveryOfferDeclined":true}'::jsonb,
        is_read = true
      WHERE id::text = ${notificationId} AND user_id = ${userId}::uuid
        AND (data->>'persistentDeliveryOffer' = 'true' OR data->>'route' LIKE '%/delivery-offer')
    `);
    return count > 0;
  }

  async resolveDeliveryOffers(
    orderKey: 'pharmacyOrderId' | 'materialOrderId',
    orderId: string,
  ): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<
      Array<{ userId: string }>
    >(Prisma.sql`
      UPDATE notifications SET data = COALESCE(data, '{}'::jsonb) || '{"deliveryOfferResolved":true}'::jsonb,
        is_read = true
      WHERE data->>${orderKey} = ${orderId}
        AND (data->>'persistentDeliveryOffer' = 'true' OR data->>'route' LIKE '%/delivery-offer')
      RETURNING user_id AS "userId"
    `);
    return [...new Set(rows.map((row) => row.userId))];
  }

  async listByUser(
    query: ListUserNotificationsQuery,
  ): Promise<NotificationView[]> {
    const where = this.buildUserNotificationWhere(query);
    const notifications = await this.prisma.notification.findMany({
      where,
      orderBy: { creeLe: 'desc' },
      take: query.limit,
      skip: query.offset,
    });

    const reservationIds = Array.from(
      new Set(
        notifications
          .map((notification) =>
            this.metadataString(notification.donnees, 'reservationId'),
          )
          .filter((value): value is string => !!value),
      ),
    );
    const reservations =
      reservationIds.length > 0
        ? await this.prisma.reservation.findMany({
            where: { id: { in: reservationIds } },
            select: {
              id: true,
              clientId: true,
              statut: true,
              client: { select: { nom: true, urlAvatar: true } },
              professionnel: {
                select: {
                  id: true,
                  utilisateur: { select: { nom: true, urlAvatar: true } },
                },
              },
              service: { select: { nom: true } },
              commandePharmacieLivraison: { select: { id: true } },
              commandeMaterielLivraison: { select: { id: true } },
            },
          })
        : [];
    const reservationById = new Map(
      reservations.map((reservation) => [reservation.id, reservation]),
    );

    const negotiationIds = Array.from(
      new Set(
        notifications
          .map((notification) =>
            this.metadataString(notification.donnees, 'negotiationId'),
          )
          .filter((value): value is string => !!value),
      ),
    );
    const negotiations =
      negotiationIds.length > 0
        ? await this.prisma.negotiation.findMany({
            where: { id: { in: negotiationIds } },
            select: {
              id: true,
              clientId: true,
              client: { select: { nom: true, urlAvatar: true } },
              service: { select: { nom: true } },
              professionnel: {
                select: {
                  id: true,
                  utilisateur: { select: { nom: true, urlAvatar: true } },
                },
              },
            },
          })
        : [];
    const negotiationById = new Map(
      negotiations.map((negotiation) => [negotiation.id, negotiation]),
    );

    const senderIds = Array.from(
      new Set(
        notifications
          .map((notification) =>
            this.metadataString(notification.donnees, 'senderId'),
          )
          .filter((value): value is string => !!value),
      ),
    );
    const senders =
      senderIds.length > 0
        ? await this.prisma.utilisateur.findMany({
            where: { id: { in: senderIds } },
            select: { id: true, nom: true, urlAvatar: true },
          })
        : [];
    const senderById = new Map(senders.map((sender) => [sender.id, sender]));

    return notifications.map((notification) => {
      const reservationId = this.metadataString(
        notification.donnees,
        'reservationId',
      );
      const reservation = reservationId
        ? reservationById.get(reservationId)
        : undefined;
      const negotiationId = this.metadataString(
        notification.donnees,
        'negotiationId',
      );
      const negotiation = negotiationId
        ? negotiationById.get(negotiationId)
        : undefined;
      const senderId = this.metadataString(notification.donnees, 'senderId');
      const sender = senderId ? senderById.get(senderId) : undefined;
      const actor = reservation
        ? notification.utilisateurId === reservation.clientId
          ? reservation.professionnel.utilisateur
          : reservation.client
        : negotiation
          ? notification.utilisateurId === negotiation.clientId
            ? negotiation.professionnel.utilisateur
            : negotiation.client
          : sender;
      const metadata = this.toMetadata(notification.donnees) ?? {};
      const serviceContext = reservation
        ? this.reservationNotificationServiceContext(reservation)
        : null;
      const normalizedMetadata = {
        ...metadata,
        ...(negotiation
          ? {
              professionalId: negotiation.professionnel.id,
              serviceName: negotiation.service.nom,
            }
          : {}),
        ...(reservation ? { reservationStatus: reservation.statut } : {}),
        ...(serviceContext
          ? { serviceName: serviceContext.displayServiceName }
          : {}),
        ...(actor ? { actorName: actor.nom, avatarUrl: actor.urlAvatar } : {}),
      };

      if (!serviceContext) {
        return this.toView(notification, normalizedMetadata);
      }
      return this.toView(
        {
          ...notification,
          titre: this.replaceServiceName(notification.titre, serviceContext),
          corps: this.replaceServiceName(notification.corps, serviceContext),
        },
        normalizedMetadata,
      );
    });
  }

  countByUser(
    query: Pick<
      ListUserNotificationsQuery,
      'userId' | 'isRead' | 'search' | 'type'
    >,
  ): Promise<number> {
    return this.prisma.notification.count({
      where: this.buildUserNotificationWhere(query),
    });
  }

  private buildUserNotificationWhere(
    query: Pick<
      ListUserNotificationsQuery,
      'userId' | 'isRead' | 'search' | 'type'
    >,
  ): Prisma.NotificationWhereInput {
    const search = query.search?.trim();
    const searchableMetadataFields = [
      'actorName',
      'senderName',
      'callerName',
      'clientName',
      'professionalName',
      'providerName',
    ];
    return {
      utilisateurId: query.userId,
      estLue: query.isRead,
      type: query.type ? this.toPrismaType(query.type) : undefined,
      ...(search
        ? {
            OR: [
              { titre: { contains: search, mode: 'insensitive' } },
              { corps: { contains: search, mode: 'insensitive' } },
              ...searchableMetadataFields.map((field) => ({
                donnees: {
                  path: [field],
                  string_contains: search,
                  mode: 'insensitive' as const,
                },
              })),
            ],
          }
        : {}),
    };
  }

  async markAsReadForUser(
    notificationId: string,
    userId: string,
  ): Promise<NotificationView | null> {
    const notification = await this.prisma.notification.findFirst({
      where: {
        id: notificationId,
        utilisateurId: userId,
      },
    });

    if (!notification) {
      return null;
    }

    const updated = await this.prisma.notification.update({
      where: { id: notificationId },
      data: { estLue: true },
    });

    return this.toView(updated);
  }

  private toPrismaType(type: NotificationType): TypeNotification {
    return PRISMA_NOTIFICATION_TYPE_BY_DOMAIN[type];
  }

  private toPrismaJson(
    data?: NotificationMetadata,
  ): Prisma.InputJsonValue | undefined {
    if (!data) {
      return undefined;
    }

    return data as Prisma.InputJsonObject;
  }

  private toView(
    notification: PrismaNotification,
    data: NotificationMetadata | null = this.toMetadata(notification.donnees),
  ): NotificationView {
    return {
      id: notification.id,
      userId: notification.utilisateurId,
      type: notification.type,
      title: notification.titre,
      body: notification.corps,
      data,
      isRead: notification.estLue,
      createdAt: notification.creeLe,
    };
  }

  private toMetadata(
    data: Prisma.JsonValue | null,
  ): NotificationMetadata | null {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return null;
    }

    return data;
  }

  private metadataString(
    data: Prisma.JsonValue | null,
    key: string,
  ): string | null {
    const metadata = this.toMetadata(data);
    const value = metadata?.[key];
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }

  private reservationNotificationServiceContext(reservation: {
    service: { nom: string };
    commandePharmacieLivraison: { id: string } | null;
    commandeMaterielLivraison: { id: string } | null;
  }): ReservationNotificationServiceContext | null {
    if (reservation.commandePharmacieLivraison) {
      return {
        sourceServiceName: reservation.service.nom,
        displayServiceName: 'Livraison de médicaments',
      };
    }
    if (reservation.commandeMaterielLivraison) {
      return {
        sourceServiceName: reservation.service.nom,
        displayServiceName: 'Livraison de matériel',
      };
    }
    return null;
  }

  private replaceServiceName(
    text: string,
    context: ReservationNotificationServiceContext,
  ): string {
    const escapedName = context.sourceServiceName.replace(
      /[.*+?^${}()|[\]\\]/g,
      '\\$&',
    );
    return text.replace(
      new RegExp(escapedName, 'gi'),
      context.displayServiceName,
    );
  }
}
