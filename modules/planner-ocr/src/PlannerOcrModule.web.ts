import type { PlannerOcrResult } from './PlannerOcr.types';

/** Web: no on-device Vision — unavailable. */
const stub = {
  isAvailable: () => false,
  recognizeText: async (_uri: string): Promise<PlannerOcrResult> => ({
    text: '',
    blocks: [],
  }),
};

export default stub;
