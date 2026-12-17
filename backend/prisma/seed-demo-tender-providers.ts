import 'dotenv/config';
import {
  ModeDeplacementService,
  PrismaClient,
  RoleUtilisateur,
  StatutKyc,
  TypeEspaceProfessionnel,
  TypePrix,
} from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as argon2 from 'argon2';
import { Pool } from 'pg';

if (process.env.NODE_ENV === 'production') {
  throw new Error('Ce seeder de démonstration est interdit en production.');
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL est requis.');

const pool = new Pool({
  connectionString,
  connectionTimeoutMillis: 8_000,
  idleTimeoutMillis: 5_000,
  allowExitOnIdle: true,
});
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

const DEMO_PASSWORD = 'JokkoTest2026!';

const PROVIDERS = [
  {
    phone: '+221780000301',
    email: 'plomberie.mermoz.demo@jokko.sn',
    name: 'Amadou Ndiaye',
    company: 'Plomberie Express Dakar',
    address: 'Mermoz Sacre-Coeur, Dakar',
    category: 'Plomberie',
    subcategory: 'Plomberie sanitaire',
    service: 'Dépannage plomberie',
    description:
      'Recherche de fuite, réparation de robinetterie et dépannage sanitaire à domicile.',
    price: 15000,
    latitude: 14.7092,
    longitude: -17.4751,
    rating: 4.8,
    reviews: 26,
  },
  {
    phone: '+221780000302',
    email: 'electricite.point-e.demo@jokko.sn',
    name: 'Fatou Diop',
    company: 'Électricité Sûre',
    address: 'Point E, Dakar',
    category: 'Électricité',
    subcategory: 'Installation électrique',
    service: 'Dépannage et installation électrique',
    description:
      'Diagnostic de panne, réparation et installation électrique résidentielle.',
    price: 18000,
    latitude: 14.6951,
    longitude: -17.4544,
    rating: 4.7,
    reviews: 21,
  },
  {
    phone: '+221780000303',
    email: 'peinture.ouakam.demo@jokko.sn',
    name: 'Moussa Fall',
    company: 'Peinture Fall et Fils',
    address: 'Ouakam, Dakar',
    category: 'Peinture',
    subcategory: 'Peinture intérieure',
    service: 'Peinture de pièces et appartements',
    description:
      'Préparation des murs et travaux de peinture intérieure sur devis.',
    price: 25000,
    latitude: 14.7234,
    longitude: -17.4891,
    rating: 4.6,
    reviews: 18,
  },
  {
    phone: '+221780000304',
    email: 'menuiserie.liberte.demo@jokko.sn',
    name: 'Aïssatou Ba',
    company: 'Menuiserie Ba',
    address: 'Liberté 6, Dakar',
    category: 'Menuiserie',
    subcategory: 'Menuiserie bois',
    service: 'Fabrication et réparation de meubles',
    description:
      'Fabrication sur mesure et réparation de portes, placards et meubles en bois.',
    price: 30000,
    latitude: 14.7215,
    longitude: -17.4564,
    rating: 4.9,
    reviews: 32,
  },
  {
    phone: '+221780000305',
    email: 'climatisation.yoff.demo@jokko.sn',
    name: 'Ibrahima Sarr',
    company: 'Clim Confort Dakar',
    address: 'Yoff, Dakar',
    category: 'Climatisation',
    subcategory: 'Installation et entretien climatisation',
    service: 'Entretien de climatiseur',
    description:
      'Nettoyage, entretien et diagnostic de climatiseurs à domicile.',
    price: 20000,
    latitude: 14.75,
    longitude: -17.48,
    rating: 4.5,
    reviews: 14,
  },
  {
    phone: '+221780000306',
    email: 'maconnerie.granddakar.demo@jokko.sn',
    name: 'Cheikh Gueye',
    company: 'Bâtir avec Gueye',
    address: 'Grand Dakar, Dakar',
    category: 'Maçonnerie',
    subcategory: 'Travaux de maçonnerie',
    service: 'Petits travaux de maçonnerie',
    description: 'Réparation de murs, enduits et petits travaux de maçonnerie.',
    price: 35000,
    latitude: 14.69,
    longitude: -17.45,
    rating: 4.4,
    reviews: 12,
  },
  {
    phone: '+221780000307',
    email: 'nettoyage.sacrecoeur.demo@jokko.sn',
    name: 'Mariama Diallo',
    company: 'Nettoyage Nette',
    address: 'Sacre-Cœur, Dakar',
    category: 'Nettoyage',
    subcategory: 'Nettoyage à domicile',
    service: 'Nettoyage de maison et appartement',
    description:
      'Nettoyage ponctuel de logements et remise en état après travaux.',
    price: 12000,
    latitude: 14.72,
    longitude: -17.47,
    rating: 4.8,
    reviews: 29,
  },
  {
    phone: '+221780000308',
    email: 'serrurerie.mamelles.demo@jokko.sn',
    name: 'Ousmane Cissé',
    company: 'Serrurerie Cissé',
    address: 'Mamelles, Dakar',
    category: 'Serrurerie',
    subcategory: 'Dépannage serrurerie',
    service: 'Ouverture et réparation de serrure',
    description:
      'Ouverture de porte, remplacement de serrure et dépannage serrurerie.',
    price: 15000,
    latitude: 14.735,
    longitude: -17.495,
    rating: 4.6,
    reviews: 17,
  },
] as const;

async function seedProviders(): Promise<void> {
  const passwordHash = await argon2.hash(DEMO_PASSWORD);

  for (const provider of PROVIDERS) {
    const category = await prisma.categorie.upsert({
      where: { nom: provider.category },
      update: {
        estActive: true,
        typeEspace: TypeEspaceProfessionnel.PRESTATAIRE,
      },
      create: {
        nom: provider.category,
        tauxCommission: 10,
        estActive: true,
        typeEspace: TypeEspaceProfessionnel.PRESTATAIRE,
      },
    });
    const subcategory = await prisma.sousCategorieService.upsert({
      where: { nom: provider.subcategory },
      update: {
        estActive: true,
        typeEspace: TypeEspaceProfessionnel.PRESTATAIRE,
      },
      create: {
        nom: provider.subcategory,
        description: `Prestations de ${provider.category.toLowerCase()} à Dakar.`,
        estActive: true,
        typeEspace: TypeEspaceProfessionnel.PRESTATAIRE,
      },
    });

    await prisma.categorieSousCategorie.upsert({
      where: {
        categorieId_sousCategorieId: {
          categorieId: category.id,
          sousCategorieId: subcategory.id,
        },
      },
      update: {},
      create: { categorieId: category.id, sousCategorieId: subcategory.id },
    });

    const user = await prisma.utilisateur.upsert({
      where: { numeroTelephone: provider.phone },
      update: {
        nom: provider.name,
        email: provider.email,
        adresse: provider.address,
        role: RoleUtilisateur.PRESTATAIRE,
        motDePasseHash: passwordHash,
        estActif: true,
      },
      create: {
        numeroTelephone: provider.phone,
        nom: provider.name,
        email: provider.email,
        adresse: provider.address,
        role: RoleUtilisateur.PRESTATAIRE,
        motDePasseHash: passwordHash,
        estActif: true,
      },
    });

    const profile = await prisma.profilProfessionnel.upsert({
      where: { utilisateurId: user.id },
      update: {
        nomEntreprise: provider.company,
        ville: 'Dakar',
        estPharmacie: false,
        estQuincaillerie: false,
        statutKyc: StatutKyc.VERIFIE,
        noteGlobale: provider.rating,
        nombreAvis: provider.reviews,
      },
      create: {
        utilisateurId: user.id,
        nomEntreprise: provider.company,
        ville: 'Dakar',
        statutKyc: StatutKyc.VERIFIE,
        noteGlobale: provider.rating,
        nombreAvis: provider.reviews,
      },
    });

    await prisma.specialiteProfessionnelle.upsert({
      where: {
        profilProfessionnelId_categorieId_sousCategorieId: {
          profilProfessionnelId: profile.id,
          categorieId: category.id,
          sousCategorieId: subcategory.id,
        },
      },
      update: {},
      create: {
        profilProfessionnelId: profile.id,
        categorieId: category.id,
        sousCategorieId: subcategory.id,
      },
    });

    const service = await prisma.service.findFirst({
      where: {
        profilProfessionnelId: profile.id,
        categorieId: category.id,
        nom: provider.service,
      },
      select: { id: true },
    });
    const serviceData = {
      nom: provider.service,
      description: provider.description,
      prix: provider.price,
      typePrix: TypePrix.NEGOCIABLE,
      modeDeplacement: ModeDeplacementService.PRESTATAIRE_SE_DEPLACE,
      dureeMinutes: 60,
      estDisponible: true,
    };

    if (service) {
      await prisma.service.update({
        where: { id: service.id },
        data: serviceData,
      });
    } else {
      await prisma.service.create({
        data: {
          ...serviceData,
          profilProfessionnelId: profile.id,
          categorieId: category.id,
        },
      });
    }

    await prisma.$executeRaw`
      UPDATE professional_profiles
      SET localisation = ST_SetSRID(
        ST_MakePoint(${provider.longitude}, ${provider.latitude}), 4326
      )::geography
      WHERE id = ${profile.id}::uuid
    `;
  }

  console.log(
    `Seeder terminé : ${PROVIDERS.length} comptes prestataires prêts pour les appels d'offres.`,
  );
  console.log(`Mot de passe commun : ${DEMO_PASSWORD}`);
  console.table(
    PROVIDERS.map(({ phone, name, company, category }) => ({
      phone,
      name,
      company,
      category,
    })),
  );
}

seedProviders()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
