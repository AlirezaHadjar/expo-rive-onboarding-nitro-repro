import type {
  HybridObject,
  HybridView,
  HybridViewMethods,
  HybridViewProps,
} from "react-native-nitro-modules";

export interface NitroRepro
  extends HybridObject<{ ios: "swift"; android: "kotlin" }> {
  getCounter(): number;
  setCounter(value: number): void;
  increment(delta: number): number;
  makeString(seed: string, repeatCount: number): string;
  measurePayload(values: number[], label: string): number;
  reset(): void;
}

export interface StressNestedPayload {
  count: number;
  enabled: boolean;
}

export interface StressPayload {
  value: number;
  label: string;
  nested: StressNestedPayload;
}

export interface StressTick {
  frame: number;
  measuredWidth: number;
  measuredHeight: number;
}

export interface StressTickCallback {
  onTick: (tick: StressTick) => void;
}

export interface NitroStressViewProps extends HybridViewProps {
  value: number;
  label: string;
  color: string;
  payload: StressPayload;
  tickCallback?: StressTickCallback;
  shouldAnimate?: boolean;
}

export interface NitroStressViewMethods extends HybridViewMethods {
  pulse(value: number): void;
}

export type NitroStressView = HybridView<
  NitroStressViewProps,
  NitroStressViewMethods
>;
