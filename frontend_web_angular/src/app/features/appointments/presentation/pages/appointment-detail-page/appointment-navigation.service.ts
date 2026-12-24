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

  /** What to announce at this distance from the manoeuvre. */
  instructionFor(step: AppointmentNavigationStep, distanceMeters: number): string {
    // Providers word the last step as if already there.
    if (step.maneuver === 'ARRIVE' && distanceMeters > NEAR_METERS)
      return 'Continuez jusqu’à votre destination.';
    const instruction = step.instruction.replace(/<[^>]+>/g, '').trim();
    if (instruction) return instruction;

    const maneuver = step.maneuver ?? '';
    if (maneuver === 'ARRIVE') return 'Vous êtes arrivé à destination.';
    if (maneuver.includes('UTURN')) return 'Faites demi-tour.';
    if (maneuver.includes('ROUNDABOUT')) return 'Entrez dans le rond-point.';
    if (maneuver.includes('LEFT')) return 'Tournez à gauche.';
    if (maneuver.includes('RIGHT')) return 'Tournez à droite.';
    return 'Continuez tout droit.';
  }

  iconFor(maneuver: string | null): string {
    const name = maneuver ?? '';
    if (name === 'ARRIVE') return 'map-pin';
    if (name.includes('UTURN')) return 'rotate-ccw';
    if (name.includes('ROUNDABOUT')) return 'refresh-cw';
    if (name === 'MERGE') return 'git-merge';
    const side = name.includes('LEFT') ? 'left' : name.includes('RIGHT') ? 'right' : null;
    if (!side) return 'move-up';
    // Keeping to one side is not turning at a corner.
    return /SLIGHT|FORK|RAMP/.test(name) ? `arrow-up-${side}` : `corner-up-${side}`;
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
