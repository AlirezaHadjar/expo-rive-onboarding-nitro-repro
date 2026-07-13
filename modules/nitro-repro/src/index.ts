import {
  callback,
  getHostComponent,
  NitroModules,
} from "react-native-nitro-modules";
import type {
  NitroRepro,
  NitroStressViewMethods,
  NitroStressViewProps,
  StressTickCallback,
} from "./NitroRepro.nitro";

export type { NitroStressView as NitroStressViewRef } from "./NitroRepro.nitro";

const NitroStressViewConfig =
  require("../nitrogen/generated/shared/json/NitroStressViewConfig.json");

export const NitroStressView = getHostComponent<
  NitroStressViewProps,
  NitroStressViewMethods
>("NitroStressView", () => NitroStressViewConfig);

export function stressCallback(
  cb: StressTickCallback,
): ReturnType<typeof callback<StressTickCallback>> {
  return callback(cb);
}

export interface NitroHammerResult {
  created: number;
  disposed: number;
  boxed: number;
  checksum: number;
}

export function createNitroRepro(): NitroRepro {
  return NitroModules.createHybridObject<NitroRepro>("NitroRepro");
}

export function hammerNitroObjects(iterations: number): NitroHammerResult {
  let checksum = 0;
  let disposed = 0;
  let boxed = 0;

  for (let index = 0; index < iterations; index += 1) {
    const object = createNitroRepro();
    object.setCounter(index);
    checksum += object.increment(index % 7);
    checksum += object.makeString("nitro", (index % 5) + 1).length;
    checksum += object.measurePayload([index, index + 1, index + 2], "payload");
    checksum += object.toString().length;

    if (index % 2 === 0) {
      const box = NitroModules.box(object);
      boxed += 1;
      checksum += box.unbox().increment(1);
    }

    if (index % 3 === 0) {
      checksum += object.equals(object) ? 1 : 0;
      object.dispose();
      disposed += 1;
    }
  }

  return {
    boxed,
    checksum,
    created: iterations,
    disposed,
  };
}
