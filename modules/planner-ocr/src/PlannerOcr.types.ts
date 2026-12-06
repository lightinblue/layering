export type PlannerOcrBlock = {
  text: string;
  /** Confidence 0–1 when the engine provides it; otherwise omitted. */
  confidence?: number;
};

export type PlannerOcrResult = {
  text: string;
  blocks: PlannerOcrBlock[];
};
