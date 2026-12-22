import { BadRequestException, Injectable } from '@nestjs/common';
import {
  Prisma,
  RoleNegociateur,
  StatutDevisMateriel,
  StatutNegotiation,
  TypeNotification,
} from '@prisma/client';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import { appHttpException } from '../../../core/http/app-http.exception';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { PrismaService } from '../../../prisma/prisma.service';
import type { CreateMaterialQuoteInput } from '../models/material-quote-input';

const MATERIAL_QUOTE_SELECT = {
  id: true,
  negotiationId: true,
  reservationId: true,
  creeParId: true,
  creePar: true,
  designation: true,
  prixUnitaire: true,
  quantite: true,
  statut: true,
  valideClientLe: true,
  validePrestataireLe: true,
  refusePar: true,
  pdfUrl: true,
  creeLe: true,
  misAJourLe: true,
} as const;

type MaterialQuoteRecord = Prisma.DevisMaterielNegotiationGetPayload<{
  select: typeof MATERIAL_QUOTE_SELECT;
}>;

const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278,
  278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584,
  584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556,
  833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278,
  278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222,
  500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500,
  500, 334, 260, 334, 584,
];
const HELVETICA_BOLD_WIDTHS = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278,
  278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584,
  584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611,
  833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333,
  278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278,
  556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556,
  500, 389, 280, 389, 584,
];

@Injectable()
export class MaterialQuoteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async listForNegotiation(requestUser: AuthUser, negotiationId: string) {
    await this.getAuthorizedNegotiation(requestUser, negotiationId);
    const quotes = await this.prisma.devisMaterielNegotiation.findMany({
      where: { negotiationId },
      orderBy: { creeLe: 'asc' },
      select: MATERIAL_QUOTE_SELECT,
    });
    return quotes.map((quote) => this.toView(quote));
  }

  async listForReservation(requestUser: AuthUser, reservationId: string) {
    const reservation = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      select: {
        clientId: true,
        professionnel: { select: { utilisateurId: true } },
      },
    });
    if (!reservation) {
      throw appHttpException('RESERVATIONS_NOT_FOUND');
    }
    if (
      reservation.clientId !== requestUser.sub &&
      reservation.professionnel.utilisateurId !== requestUser.sub
    ) {
      throw appHttpException('NEGOTIATIONS_UNAUTHORIZED');
    }

    const quotes = await this.prisma.devisMaterielNegotiation.findMany({
      where: {
        statut: { not: StatutDevisMateriel.REFUSE },
        OR: [{ reservationId }, { negotiation: { reservationId } }],
      },
      orderBy: { creeLe: 'asc' },
      select: MATERIAL_QUOTE_SELECT,
    });
    return quotes.map((quote) => this.toView(quote));
  }

  async createForReservation(
    requestUser: AuthUser,
    reservationId: string,
    items: CreateMaterialQuoteInput[],
  ) {
    const reservation = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      select: {
        clientId: true,
        statut: true,
        professionnel: { select: { utilisateurId: true } },
      },
    });
    if (!reservation) throw appHttpException('RESERVATIONS_NOT_FOUND');
    if (reservation.professionnel.utilisateurId !== requestUser.sub) {
      throw appHttpException('NEGOTIATIONS_UNAUTHORIZED');
    }
    if (
      reservation.statut !== 'CONFIRMEE' &&
      reservation.statut !== 'PAYEE_SEQUESTRE'
    ) {
      throw new BadRequestException(
        'Le matériel peut être ajouté à une réservation confirmée ou payée, avant le début de la prestation.',
      );
    }
    const quotes = await this.prisma.$transaction(
      items.map((item) =>
        this.prisma.devisMaterielNegotiation.create({
          data: {
            reservationId,
            creeParId: requestUser.sub,
            creePar: RoleNegociateur.PRESTATAIRE,
            designation: item.designation.trim(),
            prixUnitaire: Math.trunc(item.unitPrice),
            quantite: item.quantity,
            statut: StatutDevisMateriel.VALIDE,
            validePrestataireLe: new Date(),
          },
          select: MATERIAL_QUOTE_SELECT,
        }),
      ),
    );
    await this.notificationsService.createInAppNotification({
      userId: reservation.clientId,
      type: TypeNotification.AJUSTEMENT_PRIX_PROPOSE,
      title: 'Matériel à acheter pour votre réservation',
      body: `Votre prestataire a ajouté ${quotes.length} article(s). Consultez la liste du matériel à acheter dans votre réservation.`,
      data: { reservationId, materialList: true },
    });
    return quotes.map((quote) => this.toView(quote));
  }

  async createForNegotiation(
    requestUser: AuthUser,
    negotiationId: string,
    dto: CreateMaterialQuoteInput,
  ) {
    const { actor, negotiation } = await this.getAuthorizedNegotiation(
      requestUser,
      negotiationId,
    );
    await this.ensureQuotesCanChange(negotiation);
    if (actor !== 'PRESTATAIRE') {
      throw new BadRequestException(
        'Le devis matériel doit être renseigne par le prestataire.',
      );
    }

    const quote = await this.prisma.devisMaterielNegotiation.create({
      data: {
        negotiationId,
        creeParId: requestUser.sub,
        creePar: RoleNegociateur.PRESTATAIRE,
        designation: dto.designation.trim(),
        prixUnitaire: Math.trunc(Number(dto.unitPrice)),
        quantite: Math.max(1, Math.trunc(Number(dto.quantity))),
        statut: StatutDevisMateriel.VALIDE,
        validePrestataireLe: new Date(),
      },
      select: MATERIAL_QUOTE_SELECT,
    });

    await this.notifyQuoteChanged({
      negotiation,
      actor,
      title: 'Nouveau devis matériel',
      body: `${this.actorLabel(actor)} a ajouté ${quote.designation} au devis matériel.`,
    });

    return this.toView(quote);
  }

  async approveQuote(
    requestUser: AuthUser,
    negotiationId: string,
    quoteId: string,
  ) {
    const { actor, negotiation } = await this.getAuthorizedNegotiation(
      requestUser,
      negotiationId,
    );
    await this.ensureQuotesCanChange(negotiation);
    await this.ensureQuoteBelongsToNegotiation(negotiationId, quoteId);
    if (actor !== 'CLIENT') {
      throw new BadRequestException(
        'Seul le client peut valider le devis matériel.',
      );
    }

    const now = new Date();
    const quote = await this.prisma.devisMaterielNegotiation.update({
      where: { id: quoteId },
      data: {
        statut: StatutDevisMateriel.VALIDE,
        valideClientLe: now,
      },
      select: MATERIAL_QUOTE_SELECT,
    });

    await this.notifyQuoteChanged({
      negotiation,
      actor,
      title: 'Devis matériel validé',
      body: `${this.actorLabel(actor)} a validé ${quote.designation}.`,
    });

    return this.toView(quote);
  }

  async rejectQuote(
    requestUser: AuthUser,
    negotiationId: string,
    quoteId: string,
  ) {
    const { actor, negotiation } = await this.getAuthorizedNegotiation(
      requestUser,
      negotiationId,
    );
    await this.ensureQuotesCanChange(negotiation);
    await this.ensureQuoteBelongsToNegotiation(negotiationId, quoteId);
    if (actor !== 'CLIENT') {
      throw new BadRequestException(
        'Seul le client peut refuser le devis matériel.',
      );
    }

    const quote = await this.prisma.devisMaterielNegotiation.update({
      where: { id: quoteId },
      data: {
        statut: StatutDevisMateriel.REFUSE,
        refusePar: RoleNegociateur.CLIENT,
      },
      select: MATERIAL_QUOTE_SELECT,
    });

    await this.notifyQuoteChanged({
      negotiation,
      actor,
      title: 'Devis matériel refusé',
      body: `${this.actorLabel(actor)} a refusé ${quote.designation}.`,
    });

    return this.toView(quote);
  }

  async finalizeForReservation(
    requestUser: AuthUser,
    negotiationId: string,
    reservationId: string,
  ) {
    const { negotiation } = await this.getAuthorizedNegotiation(
      requestUser,
      negotiationId,
    );
    if (
      negotiation.reservationId &&
      negotiation.reservationId !== reservationId
    ) {
      throw appHttpException('NEGOTIATIONS_UNAUTHORIZED');
    }
    if (
      negotiation.statut !== 'ACCEPTEE' &&
      negotiation.statut !== 'CONVERTIE_EN_RESERVATION'
    ) {
      throw appHttpException('NEGOTIATIONS_ACCEPTED_REQUIRED');
    }

    // The quotes, the PDF link and the chat message are all attached to this
    // reservation, so it must exist and belong to the very same client and
    // professional as the negotiation. Otherwise a participant could write
    // into a stranger's conversation by guessing a reservation id.
    const reservation = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      select: { clientId: true, professionnelId: true },
    });
    if (!reservation) {
      throw appHttpException('RESERVATIONS_NOT_FOUND');
    }
    if (
      reservation.clientId !== negotiation.clientId ||
      reservation.professionnelId !== negotiation.professionnelId
    ) {
      throw appHttpException('NEGOTIATIONS_UNAUTHORIZED');
    }

    await this.prisma.devisMaterielNegotiation.updateMany({
      where: { negotiationId, statut: StatutDevisMateriel.EN_ATTENTE },
      data: { statut: StatutDevisMateriel.VALIDE },
    });
    const quotes = await this.prisma.devisMaterielNegotiation.findMany({
      where: { negotiationId },
      orderBy: { creeLe: 'asc' },
      select: MATERIAL_QUOTE_SELECT,
    });
    if (quotes.length === 0) {
      return { ready: true, quoteCount: 0, pdfUrl: null };
    }
    const validQuotes = quotes.filter((quote) => quote.statut === 'VALIDE');
    if (validQuotes.length === 0) {
      return { ready: true, quoteCount: 0, pdfUrl: null };
    }

    const pdfUrl = `/api/v1/negotiations/${negotiationId}/material-quotes.pdf`;

    // Finalizing twice must not post the same message and notifications again.
    const alreadyFinalized = validQuotes.every(
      (quote) => quote.reservationId === reservationId && quote.pdfUrl,
    );
    if (alreadyFinalized) {
      return { ready: true, quoteCount: validQuotes.length, pdfUrl };
    }

    const total = validQuotes.reduce(
      (sum, quote) => sum + Number(quote.prixUnitaire) * quote.quantite,
      0,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.devisMaterielNegotiation.updateMany({
        where: { negotiationId, statut: StatutDevisMateriel.VALIDE },
        data: { reservationId, pdfUrl },
      });

      const reservationConversation = await tx.conversation.findUnique({
        where: { reservationId },
      });
      const participantConversation = reservationConversation
        ? null
        : await tx.conversation.findFirst({
            where: {
              clientId: negotiation.clientId,
              prestataireId: negotiation.professionnel.utilisateurId,
            },
            orderBy: [{ dernierMessageLe: 'desc' }, { creeLe: 'desc' }],
          });
      const conversation =
        reservationConversation ??
        (participantConversation
          ? participantConversation.reservationId
            ? participantConversation
            : await tx.conversation.update({
                where: { id: participantConversation.id },
                data: { reservationId },
              })
          : await tx.conversation.create({
              data: {
                reservationId,
                clientId: negotiation.clientId,
                prestataireId: negotiation.professionnel.utilisateurId,
              },
            }));

      await tx.message.create({
        data: {
          conversationId: conversation.id,
          expediteurId: requestUser.sub,
          contenu: this.buildFinalMessage(validQuotes, total),
          urlMedia: pdfUrl,
        },
      });
      await tx.conversation.update({
        where: { id: conversation.id },
        data: { dernierMessageLe: new Date() },
      });
    });

    await this.notificationsService.createManyInAppNotifications([
      {
        userId: negotiation.clientId,
        type: TypeNotification.AJUSTEMENT_PRIX_ACCEPTE,
        title: 'Devis matériel finalisé',
        body: 'Le devis matériel validé est disponible dans la discussion.',
        data: { negotiationId, reservationId, pdfUrl },
      },
      {
        userId: negotiation.professionnel.utilisateurId,
        type: TypeNotification.AJUSTEMENT_PRIX_ACCEPTE,
        title: 'Devis matériel finalisé',
        body: 'Le devis matériel validé est disponible dans la discussion.',
        data: { negotiationId, reservationId, pdfUrl },
      },
    ]);

    return { ready: true, quoteCount: validQuotes.length, pdfUrl };
  }

  async buildPdfBuffer(requestUser: AuthUser, negotiationId: string) {
    const { negotiation } = await this.getAuthorizedNegotiation(
      requestUser,
      negotiationId,
    );
    const quotes = await this.prisma.devisMaterielNegotiation.findMany({
      where: { negotiationId },
      orderBy: { creeLe: 'asc' },
      select: MATERIAL_QUOTE_SELECT,
    });
    const validQuotes = quotes.filter((quote) => quote.statut === 'VALIDE');
    const total = validQuotes.reduce(
      (sum, quote) => sum + Number(quote.prixUnitaire) * quote.quantite,
      0,
    );
    return this.createInvoicePdf({
      negotiation,
      quotes: validQuotes,
      total,
    });
  }

  private async getAuthorizedNegotiation(
    requestUser: AuthUser,
    negotiationId: string,
  ) {
    const negotiation = await this.prisma.negotiation.findUnique({
      where: { id: negotiationId },
      include: {
        client: { select: { id: true, nom: true } },
        professionnel: {
          select: {
            id: true,
            utilisateurId: true,
            nomEntreprise: true,
            utilisateur: { select: { nom: true } },
          },
        },
        service: { select: { nom: true } },
      },
    });
    if (!negotiation) {
      throw appHttpException('NEGOTIATIONS_NOT_FOUND');
    }
    if (negotiation.clientId === requestUser.sub) {
      return { negotiation, actor: 'CLIENT' as const };
    }
    if (requestUser.role === 'PRESTATAIRE' || requestUser.role === 'MEDECIN') {
      const profile = await this.prisma.profilProfessionnel.findUnique({
        where: { utilisateurId: requestUser.sub },
        select: { id: true },
      });
      if (profile?.id === negotiation.professionnelId) {
        return { negotiation, actor: 'PRESTATAIRE' as const };
      }
    }
    throw appHttpException('NEGOTIATIONS_UNAUTHORIZED');
  }

  /**
   * A closed negotiation takes no more articles, and a quote already sent to
   * the chat as a PDF must not change afterwards.
   */
  private async ensureQuotesCanChange(negotiation: {
    id: string;
    statut: StatutNegotiation;
  }) {
    if (
      negotiation.statut === StatutNegotiation.REFUSEE ||
      negotiation.statut === StatutNegotiation.ANNULEE
    ) {
      throw appHttpException('NEGOTIATIONS_QUOTE_LOCKED');
    }
    const finalized = await this.prisma.devisMaterielNegotiation.findFirst({
      where: { negotiationId: negotiation.id, pdfUrl: { not: null } },
      select: { id: true },
    });
    if (finalized) {
      throw appHttpException('NEGOTIATIONS_QUOTE_LOCKED');
    }
  }

  private async ensureQuoteBelongsToNegotiation(
    negotiationId: string,
    quoteId: string,
  ) {
    const quote = await this.prisma.devisMaterielNegotiation.findFirst({
      where: { id: quoteId, negotiationId },
      select: { id: true },
    });
    if (!quote) {
      throw appHttpException('NEGOTIATIONS_NOT_FOUND');
    }
  }

  private async notifyQuoteChanged(params: {
    negotiation: Awaited<
      ReturnType<MaterialQuoteService['getAuthorizedNegotiation']>
    >['negotiation'];
    actor: 'CLIENT' | 'PRESTATAIRE';
    title: string;
    body: string;
  }) {
    const recipientId =
      params.actor === 'CLIENT'
        ? params.negotiation.professionnel.utilisateurId
        : params.negotiation.clientId;
    await this.notificationsService.createInAppNotification({
      userId: recipientId,
      type: TypeNotification.AJUSTEMENT_PRIX_PROPOSE,
      title: params.title,
      body: params.body,
      data: {
        negotiationId: params.negotiation.id,
        serviceId: params.negotiation.serviceId,
      },
    });
  }

  private actorLabel(actor: 'CLIENT' | 'PRESTATAIRE'): string {
    return actor === 'CLIENT' ? 'Le client' : 'Le prestataire';
  }

  private toView(quote: MaterialQuoteRecord) {
    return {
      id: quote.id,
      negotiationId: quote.negotiationId,
      reservationId: quote.reservationId,
      createdByUserId: quote.creeParId,
      createdBy: quote.creePar,
      designation: quote.designation,
      unitPrice: Number(quote.prixUnitaire),
      quantity: quote.quantite,
      status: quote.statut,
      clientValidatedAt: quote.valideClientLe,
      providerValidatedAt: quote.validePrestataireLe,
      rejectedBy: quote.refusePar,
      pdfUrl: quote.pdfUrl,
      createdAt: quote.creeLe,
      updatedAt: quote.misAJourLe,
    };
  }

  private buildFinalMessage(
    quotes: MaterialQuoteRecord[],
    total: number,
  ): string {
    return [
      'Devis matériel finalise',
      '',
      'Le devis matériel valide est joint à ce message au format PDF.',
      `Nombre d'articles valides : ${quotes.length}`,
      `Total matériel : ${this.formatAmount(total)} FCFA`,
      '',
      'Vous pouvez consulter le document joint pour voir le détail des articles, les quantités et les prix.',
    ].join('\n');
  }

  private createInvoicePdf(params: {
    negotiation: Awaited<
      ReturnType<MaterialQuoteService['getAuthorizedNegotiation']>
    >['negotiation'];
    quotes: MaterialQuoteRecord[];
    total: number;
  }): Buffer {
    const pageWidth = 595;
    const margin = 42;
    const rowHeight = 30;
    const pages = this.paginateQuotes(params.quotes);
    const providerName =
      params.negotiation.professionnel.nomEntreprise ||
      params.negotiation.professionnel.utilisateur.nom;
    const invoiceRef = `DM-${params.negotiation.id.slice(0, 8).toUpperCase()}`;
    const createdAt = new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date());
    const reservationRef =
      params.negotiation.reservationId ||
      'Réservation en cours de finalisation';

    const firstPageHeader: string[] = [
      '1 1 1 rg 0 0 595 842 re f',
      '0.12 0.38 0.18 rg 0 760 595 82 re f',
      '1 1 1 rg',
      this.pdfText('JOKKO DIMBALI', margin, 810, 16, 'F2'),
      this.pdfText('DEVIS MATÉRIEL', margin, 784, 24, 'F2'),
      this.pdfText(
        'Document joint à la réservation finalisée',
        margin,
        768,
        10,
        'F1',
      ),
      '0.94 0.98 0.94 rg 392 776 145 38 re f',
      '0.12 0.38 0.18 rg',
      this.pdfText(invoiceRef, 408, 799, 13, 'F2'),
      this.pdfText(`Date : ${createdAt}`, 408, 783, 10, 'F1'),

      '0.96 0.97 0.96 rg 42 666 238 70 re f',
      '0.96 0.97 0.96 rg 315 666 238 70 re f',
      '0.12 0.38 0.18 rg',
      this.pdfText('CLIENT', 58, 710, 10, 'F2'),
      this.pdfText('PRESTATAIRE', 331, 710, 10, 'F2'),
      '0.05 0.07 0.10 rg',
      this.pdfText(
        this.truncatePdfText(params.negotiation.client.nom, 42),
        58,
        688,
        13,
        'F1',
      ),
      this.pdfText(this.truncatePdfText(providerName, 42), 331, 688, 13, 'F1'),

      '0.99 0.99 0.98 rg 42 574 511 62 re f',
      '0.12 0.38 0.18 rg',
      this.pdfText('PRESTATION', 58, 612, 10, 'F2'),
      this.pdfText('RÉFÉRENCE RÉSERVATION', 315, 612, 10, 'F2'),
      '0.05 0.07 0.10 rg',
      this.pdfText(
        this.truncatePdfText(params.negotiation.service.nom, 40),
        58,
        590,
        12,
        'F1',
      ),
      this.pdfText(this.truncatePdfText(reservationRef, 38), 315, 590, 9, 'F1'),
    ];
    const tableHeader = (barY: number): string[] => [
      `0.05 0.07 0.10 rg 42 ${barY} 511 32 re f`,
      '1 1 1 rg',
      this.pdfText('Désignation', 58, barY + 12, 10, 'F2'),
      this.pdfTextRight('Prix unitaire', 382, barY + 12, 10, 'F2'),
      this.pdfTextRight('Qté', 430, barY + 12, 10, 'F2'),
      this.pdfTextRight('Total', 535, barY + 12, 10, 'F2'),
    ];

    const streams = pages.map((quotes, pageIndex) => {
      const isFirst = pageIndex === 0;
      const isLast = pageIndex === pages.length - 1;
      const tableTop = isFirst ? 450 : 760;
      const ops = isFirst
        ? [
            ...firstPageHeader,
            '0.12 0.38 0.18 rg',
            this.pdfText('DÉTAIL DES ARTICLES VALIDES', margin, 526, 13, 'F2'),
            ...tableHeader(480),
          ]
        : ['1 1 1 rg 0 0 595 842 re f', ...tableHeader(790)];

      quotes.forEach((quote, index) => {
        const y = tableTop - index * rowHeight;
        const amount = Number(quote.prixUnitaire) * quote.quantite;
        ops.push(index % 2 === 0 ? '1 1 1 rg' : '0.985 0.99 0.985 rg');
        ops.push(`42 ${y} 511 ${rowHeight} re f`);
        ops.push('0.88 0.90 0.88 rg 42 ' + y + ' 511 0.5 re f');
        ops.push('0.05 0.07 0.10 rg');
        ops.push(
          this.pdfText(
            this.truncatePdfText(quote.designation, 34),
            58,
            y + 11,
            10,
            'F1',
          ),
        );
        ops.push(
          this.pdfTextRight(
            `${this.formatPdfAmount(Number(quote.prixUnitaire))} FCFA`,
            382,
            y + 11,
            10,
            'F1',
          ),
        );
        ops.push(
          this.pdfTextRight(String(quote.quantite), 430, y + 11, 10, 'F1'),
        );
        ops.push(
          this.pdfTextRight(
            `${this.formatPdfAmount(amount)} FCFA`,
            535,
            y + 11,
            10,
            'F1',
          ),
        );
      });

      if (isLast) {
        const totalBoxY = tableTop - quotes.length * rowHeight - 58;
        ops.push('0.93 0.98 0.93 rg');
        ops.push(`315 ${totalBoxY} 238 54 re f`);
        ops.push('0.12 0.38 0.18 rg');
        ops.push(`315 ${totalBoxY + 50} 238 4 re f`);
        ops.push('0.05 0.07 0.10 rg');
        ops.push(this.pdfText('TOTAL MATÉRIEL', 335, totalBoxY + 34, 10, 'F2'));
        ops.push(
          this.pdfTextRight(
            `${this.formatPdfAmount(params.total)} FCFA`,
            535,
            totalBoxY + 12,
            15,
            'F2',
          ),
        );
        ops.push('0.96 0.97 0.96 rg 42 118 511 52 re f');
        ops.push('0.05 0.07 0.10 rg');
        ops.push(this.pdfText('Validation client', 58, 148, 10, 'F2'));
        ops.push(
          this.pdfText(
            'Les articles ci-dessus ont été valides avant la finalisation de la réservation.',
            58,
            132,
            9,
            'F1',
          ),
        );
      }
      ops.push('0.42 0.45 0.50 rg');
      ops.push(
        this.pdfText(
          'Document généré automatiquement par Jokko Dimbali.',
          margin,
          76,
          9,
          'F1',
        ),
      );
      ops.push(
        this.pdfTextRight(
          `${invoiceRef} - page ${pageIndex + 1}/${pages.length}`,
          553,
          76,
          9,
          'F1',
        ),
      );
      return ops.join('\n');
    });

    // 1 catalog, 2 page tree, 3 and 4 fonts, then a page and its content each.
    const objects = [
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      `2 0 obj << /Type /Pages /Kids [${streams.map((_, index) => `${5 + index * 2} 0 R`).join(' ')}] /Count ${streams.length} >> endobj`,
      '3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> endobj',
      '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >> endobj',
      ...streams.flatMap((stream, index) => [
        `${5 + index * 2} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + index * 2} 0 R >> endobj`,
        `${6 + index * 2} 0 obj << /Length ${Buffer.byteLength(stream, 'latin1')} >> stream\n${stream}\nendstream endobj`,
      ]),
    ];
    let body = '%PDF-1.4\n';
    const offsets = [0];
    for (const object of objects) {
      offsets.push(Buffer.byteLength(body, 'latin1'));
      body += `${object}\n`;
    }
    const xrefOffset = Buffer.byteLength(body, 'latin1');
    body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    body += offsets
      .slice(1)
      .map((offset) => `${offset.toString().padStart(10, '0')} 00000 n \n`)
      .join('');
    body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
    return Buffer.from(body, 'latin1');
  }

  /**
   * Splits the articles so that none is left out and the total block never
   * overlaps the footer: it only goes on the last page, which holds fewer rows.
   */
  private paginateQuotes(
    quotes: MaterialQuoteRecord[],
  ): MaterialQuoteRecord[][] {
    const pages: MaterialQuoteRecord[][] = [];
    let remaining = quotes;
    while (remaining.length > (pages.length === 0 ? 6 : 17)) {
      const capacity = pages.length === 0 ? 12 : 22;
      const take = Math.min(capacity, remaining.length - 1);
      pages.push(remaining.slice(0, take));
      remaining = remaining.slice(take);
    }
    pages.push(remaining);
    return pages;
  }

  private pdfText(
    text: string,
    x: number,
    y: number,
    size: number,
    font: 'F1' | 'F2',
  ): string {
    return `BT /${font} ${size} Tf ${x} ${y} Td (${this.escapePdfText(text)}) Tj ET`;
  }

  private pdfTextRight(
    text: string,
    rightX: number,
    y: number,
    size: number,
    font: 'F1' | 'F2',
  ): string {
    const estimatedWidth = this.estimatePdfTextWidth(text, size, font);
    return this.pdfText(
      text,
      Math.max(42, rightX - estimatedWidth),
      y,
      size,
      font,
    );
  }

  private estimatePdfTextWidth(
    text: string,
    size: number,
    font: 'F1' | 'F2',
  ): number {
    const widths = font === 'F2' ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS;
    let total = 0;
    for (const char of this.toWinAnsi(text)) {
      const code = char.charCodeAt(0);
      total += code >= 32 && code <= 126 ? widths[code - 32] : widths[65 - 32];
    }
    return (total * size) / 1000;
  }

  /**
   * Standard PDF fonts read WinAnsi (Windows-1252): French accents are kept.
   * A character that has no WinAnsi form falls back to its unaccented base.
   */
  private toWinAnsi(value: string): string {
    return value
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/[\u202f\u00a0]/g, ' ')
      .replace(/\u2026/g, '...')
      .replace(/[^\x20-\x7e\u00a1-\u00ff\u0152\u0153\u20ac]/g, (char) =>
        char
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^\x20-\x7e]/g, '?'),
      );
  }

  private escapePdfText(value: string): string {
    return this.toWinAnsi(value)
      .replace(/\u0152/g, '\x8c')
      .replace(/\u0153/g, '\x9c')
      .replace(/\u20ac/g, '\x80')
      .replace(/[()\\]/g, '\\$&');
  }

  private truncatePdfText(value: string, maxLength: number): string {
    const normalized = value.trim();
    return normalized.length > maxLength
      ? `${normalized.slice(0, Math.max(0, maxLength - 3))}...`
      : normalized;
  }

  private formatAmount(value: number): string {
    return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(
      value || 0,
    );
  }

  private formatPdfAmount(value: number): string {
    const amount = Math.trunc(Number.isFinite(value) ? value : 0);
    return amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
}
