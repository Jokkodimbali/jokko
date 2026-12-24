import { AppointmentNavigationService } from './appointment-navigation.service';

describe('AppointmentNavigationService', () => {
  const service = new AppointmentNavigationService();
  const step = (maneuver: string | null, instruction = '') => ({ maneuver, instruction });

  it.each([
    ['TURN_LEFT', 'corner-up-left'],
    ['TURN_SHARP_RIGHT', 'corner-up-right'],
    ['TURN_SLIGHT_LEFT', 'arrow-up-left'],
    ['FORK_RIGHT', 'arrow-up-right'],
    ['RAMP_LEFT', 'arrow-up-left'],
    ['UTURN_RIGHT', 'rotate-ccw'],
    ['ROUNDABOUT_LEFT', 'refresh-cw'],
    ['MERGE', 'git-merge'],
    ['ARRIVE', 'map-pin'],
    ['STRAIGHT', 'move-up'],
    ['DEPART', 'move-up'],
    [null, 'move-up'],
  ])('shows %s with the icon %s', (maneuver, icon) => {
    expect(service.iconFor(maneuver)).toBe(icon);
  });

  it.each([
    ['TURN_LEFT', 'Tournez à gauche.'],
    ['TURN_SLIGHT_RIGHT', 'Tournez à droite.'],
    ['UTURN_LEFT', 'Faites demi-tour.'],
    ['ROUNDABOUT_RIGHT', 'Entrez dans le rond-point.'],
    ['ARRIVE', 'Vous êtes arrivé à destination.'],
    ['STRAIGHT', 'Continuez tout droit.'],
  ])('words %s when the provider says nothing', (maneuver, words) => {
    expect(service.instructionFor(step(maneuver), 20)).toBe(words);
  });

  it('keeps the words of the provider, without its markup', () => {
    expect(service.instructionFor(step('TURN_LEFT', 'Prendre <b>Rue 10</b>'), 300)).toBe(
      'Prendre Rue 10',
    );
  });

  it('announces the arrival only once there, whatever the provider says', () => {
    const arrival = step('ARRIVE', 'Vous êtes arrivé à destination.');
    expect(service.instructionFor(arrival, 430)).toBe('Continuez jusqu’à votre destination.');
    expect(service.instructionFor(arrival, 30)).toBe('Vous êtes arrivé à destination.');
  });
});
