import { MaterialQuoteService } from './material-quote.service';

type PdfBuilder = {
  createInvoicePdf(params: unknown): Buffer;
};

const negotiation = {
  id: 'abcdef12-0000-0000-0000-000000000000',
  reservationId: 'reservation-1',
  client: { nom: 'Awa Diop' },
  service: { nom: 'Plomberie' },
  professionnel: { nomEntreprise: 'Jokko SA', utilisateur: { nom: 'Modou' } },
};

describe('Material quote PDF', () => {
  const service = new MaterialQuoteService(
    {} as never,
    {} as never,
  ) as unknown as PdfBuilder;

  it.each([1, 6, 7, 10, 18, 29, 30, 50])(
    'lists all %i articles and a single total',
    (count) => {
      const quotes = Array.from({ length: count }, (_, index) => ({
        designation: `Article-${index + 1}.`,
        prixUnitaire: 1000,
        quantite: 1,
      }));

      const pdf = service
        .createInvoicePdf({ negotiation, quotes, total: count * 1000 })
        .toString('latin1');

      for (const quote of quotes) {
        expect(pdf).toContain(`(${quote.designation})`);
      }
      expect(pdf.match(/TOTAL MAT\xc9RIEL/g)).toHaveLength(1);
      const pages = Number(/\/Count (\d+)/.exec(pdf)?.[1]);
      expect(pdf.match(/\/Type \/Page /g)).toHaveLength(pages);
      // Nothing may be drawn below the footer.
      const positions = [...pdf.matchAll(/ (\d+) Td \(Article-/g)].map((m) =>
        Number(m[1]),
      );
      expect(Math.min(...positions)).toBeGreaterThan(100);
    },
  );

  it('keeps French accents readable and declares the font encoding', () => {
    const buffer = service.createInvoicePdf({
      negotiation,
      quotes: [
        { designation: 'Câble électrique', prixUnitaire: 1500, quantite: 2 },
      ],
      total: 3000,
    });
    const pdf = buffer.toString('latin1');

    expect(pdf).toContain('/Encoding /WinAnsiEncoding');
    expect(pdf).toContain('(C\xe2ble \xe9lectrique)');
    // The declared stream length matches the real bytes (accents are 1 byte each).
    for (const match of pdf.matchAll(/\/Length (\d+) >> stream\n/g)) {
      const start = (match.index ?? 0) + match[0].length;
      expect(
        pdf.slice(start + Number(match[1]), start + Number(match[1]) + 10),
      ).toContain('endstream');
    }
  });
});
