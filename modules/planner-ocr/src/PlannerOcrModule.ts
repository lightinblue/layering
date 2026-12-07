import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { PlannerOcrResult } from './PlannerOcr.types';

declare class PlannerOcrNativeModule extends NativeModule {
  isAvailable(): boolean;
  recognizeText(uri: string): Promise<PlannerOcrResult>;
}

const native =
  requireOptionalNativeModule<PlannerOcrNativeModule>('PlannerOcr');

/** Silent stub when native module missing (Expo Go / pre-rebuild). */
const stub: PlannerOcrNativeModule = {
  isAvailable: () => false,
  recognizeText: async () => ({ text: '', blocks: [] }),
  addListener: () => ({ remove: () => {} }),
  removeListener: () => {},
  removeAllListeners: () => {},
  emit: () => {},
  listenerCount: () => 0,
} as unknown as PlannerOcrNativeModule;

export default native ?? stub;
