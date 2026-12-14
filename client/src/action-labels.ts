// One gerund per action kind, shared by the action pill above Alex and the
// click-to-inspect card (step 11.4), so the two can never describe the same
// action differently.
import type { ActionKind } from '../../sim/actions.ts';

export const ACTION_LABELS: Record<ActionKind, string> = {
  go_to: 'walking',
  drive_to: 'driving',
  eat: 'eating',
  sleep: 'sleeping',
  shower: 'showering',
  use_toilet: 'toilet',
  relax: 'relaxing',
  work: 'working',
  buy: 'shopping',
  fly: 'travelling',
  heal: 'at the doctor',
  exercise: 'exercising',
  study: 'studying',
  pay_bills: 'paying bills',
  hike: 'hiking',
  talk_to: 'talking',
  wait: 'waiting',
};
