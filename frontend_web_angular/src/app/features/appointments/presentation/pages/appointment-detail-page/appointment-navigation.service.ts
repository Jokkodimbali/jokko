import { Injectable } from '@angular/core';

export type AppointmentNavigationStep = {
  instruction: string;
  maneuver: string | null;
};

export type AppointmentNavigationInstruction = {
  id: string;
  instruction: string;
  maneuver: string | null;
  distanceMeters: number | null;
};

const NEAR_METERS = 40;

@Injectable({ providedIn: 'root' })
export class AppointmentNavigationService {
  private lastSpokenNavigationKey = '';

  normalizeInstruction(step: AppointmentNavigationStep): string {
    const instruction = step.instruction.replace(/<[^>]+>/g, '').trim();
    if (instruction) return instruction;

    const maneuver = step.maneuver?.toUpperCase() ?? '';
    if (maneuver.includes('LEFT')) return 'Tournez a gauche.';
    if (maneuver.includes('RIGHT')) return 'Tournez a droite.';
    if (maneuver.includes('UTURN')) return 'Faites demi-tour.';
    if (maneuver.includes('ROUNDABOUT')) return 'Entrez dans le rond-point.';
    return 'Continuez tout droit.';
  }

  resetVoice(): void {
    this.lastSpokenNavigationKey = '';
  }

  cancelVoice(): void {
    if (typeof window !== 'undefined') {
      window.speechSynthesis?.cancel();
    }
    this.resetVoice();
  }

  speakInstruction(
    navigation: AppointmentNavigationInstruction,
    distanceLabel: string,
    force = false,
  ): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    // Said once when it comes up, and once more on the spot.
    const near = navigation.distanceMeters !== null && navigation.distanceMeters <= NEAR_METERS;
    const key = `${navigation.id}|${navigation.instruction}|${near}`;
    if (!force && key === this.lastSpokenNavigationKey) return;

    this.lastSpokenNavigationKey = key;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(
      navigation.distanceMeters && navigation.distanceMeters > NEAR_METERS
        ? `Dans ${distanceLabel}, ${navigation.instruction}`
        : navigation.instruction,
    );
    utterance.lang = 'fr-FR';
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  }
}
