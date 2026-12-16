import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { AppFooterComponent } from '../../../../shared/ui/app-footer/app-footer.component';

@Component({
  selector: 'app-about-page',
  standalone: true,
  imports: [CommonModule, RouterLink, LucideAngularModule, AppFooterComponent],
  templateUrl: './about-page.component.html',
  styleUrl: './about-page.component.scss',
})
export class AboutPageComponent {
  protected readonly values = [
    {
      icon: 'shield-check',
      title: 'Confiance',
      text: 'Des profils structures pour mieux comprendre le service, la spécialité et les avis.',
    },
    {
      icon: 'handshake',
      title: 'Proximite',
      text: 'Un accès simple aux prestataires et médecins utiles dans la vie quotidienne.',
    },
    {
      icon: 'sparkles',
      title: 'Clarite',
      text: 'Des parcours courts, des informations visibles et des actions faciles a trouver.',
    },
  ];

  protected readonly milestones = [
    'Le client recherche un service, une spécialité, un médecin ou un prestataire.',
    'La page Services affiche les profils avec spécialité, disponibilité, avis, zone et action utile.',
    'Le client contacte, negocie un prix ou prend rendez-vous selon le type de professionnel.',
    'Les messages, favoris et rendez-vous gardent le contexte pour suivre la relation facilement.',
  ];

  protected readonly audiences = [
    {
      title: 'Clients',
      text: 'Trouver rapidement un professionnel fiable, comprendre son domaine et lancer la bonne action.',
    },
    {
      title: 'Prestataires',
      text: 'Presenter ses services, recevoir des demandes, négocier et developper sa visibilite locale.',
    },
    {
      title: 'Medecins',
      text: 'Afficher la spécialité, centraliser les rendez-vous et permettre aux patients de se deplacer au bon endroit.',
    },
  ];

  protected readonly strengths = [
    'Recherche centralisee pour médecins et prestataires',
    'Spécialité visible directement sur les cartes',
    'Favoris pour retrouver les professionnels importants',
    'Messagerie avec pièces jointes, images et vocal',
    'Rendez-vous médicaux separes des négociations de service',
    'Parcours pense pour le client comme pour le professionnel',
  ];

  protected readonly detailedProcesses = [
    {
      icon: 'wallet-cards',
      title: 'Négociation avec un prestataire',
      text: 'Pour les services non médicaux, le client peut lancer une proposition de prix. La discussion garde le contexte du prestataire, du service demande et des échanges afin de clarifier le besoin avant de confirmer.',
    },
    {
      icon: 'scale',
      title: 'Signalement de litige',
      text: "Si une prestation pose problème, le client peut signaler un litige depuis son espace. Le suivi permet d'expliquer la situation, conserver les messages utiles et suivre l'évolution du dossier.",
    },
    {
      icon: 'user-round-cog',
      title: 'Suivi des prestataires',
      text: 'Les prestataires disposent d un espace pour suivre leurs demandes, leurs négociations, leurs clients, leur profil et les informations importantes liees a leur activité.',
    },
    {
      icon: 'calendar-check',
      title: 'Suivi des rendez-vous médicaux',
      text: 'Pour les médecins, le parcours est separe de la négociation : le client prend rendez-vous, se deplace au cabinet ou au point de consultation, puis retrouve son historique dans ses rendez-vous.',
    },
    {
      icon: 'message-circle',
      title: 'Messagerie et preuves utiles',
      text: 'La messagerie permet de discuter, envoyer des images, pièces jointes ou messages vocaux. Elle garde une trace claire pour le client, le prestataire et le suivi en cas de besoin.',
    },
  ];
}
