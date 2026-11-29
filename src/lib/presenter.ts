import type { Deck } from "./model";

export type PresenterPayload = {
  deck?: Deck;
  index: number;
  total: number;
  step: number;
  steps: number;
  elapsed: number;
  phase: "run" | "black" | "white";
  paused: boolean;
  slideTimes: number[];
  currentSlideSec: number;
  elapsedMs: number;
  slideTimesMs: number[];
};
