import {
  DataBindMode,
  Fit,
  type RiveFile,
  RiveView,
  useRive,
  useRiveColor,
  useRiveEnum,
  useRiveFile,
  useRiveNumber,
  useRiveString,
  useRiveTrigger,
  useViewModelInstance,
  type ViewModelColorProperty,
  type ViewModelEnumProperty,
  type ViewModelInstance,
  type ViewModelNumberProperty,
  type ViewModelStringProperty,
  type ViewModelTriggerProperty,
} from "@rive-app/react-native";
import {
  hammerNitroObjects,
  NitroStressView,
  stressCallback,
  type NitroStressViewRef,
} from "@repro/nitro-repro";
import { StatusBar } from "expo-status-bar";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

type ViewModelResult = ReturnType<typeof useViewModelInstance>;

interface PublicRewardsRef {
  hammer: () => void;
}

const TRIGGER_HAMMER_INTERVAL_MS = 16;
const NITRO_HAMMER_INTERVAL_MS = 16;
const NITRO_HAMMER_ITERATIONS = 128;
const AUTO_REMOUNT_INTERVAL_MS = 240;
const REMOUNT_GAP_MS = 20;
const DEFAULT_PUBLIC_RIVE_ENABLED = true;
const DEFAULT_NITRO_ENABLED = true;
const DEFAULT_NITRO_VIEW_ENABLED = true;
const DEFAULT_STALE_RIVE_PROPERTY_STRESS_ENABLED = true;
const NITRO_VIEW_COUNT = 32;
const PUBLIC_RIVE_VIEW_COUNT = 8;
const STALE_MUTATION_PASSES = 4;

const retainedPublicRiveProperties: {
  colors: ViewModelColorProperty[];
  enums: ViewModelEnumProperty[];
  instances: ViewModelInstance[];
  numbers: ViewModelNumberProperty[];
  strings: ViewModelStringProperty[];
  triggers: ViewModelTriggerProperty[];
} = {
  colors: [],
  enums: [],
  instances: [],
  numbers: [],
  strings: [],
  triggers: [],
};

function getViewModelInstance(result: ViewModelResult): ViewModelInstance | null {
  if (result && typeof result === "object" && "instance" in result) {
    return result.instance as ViewModelInstance | null;
  }

  return (result as ViewModelInstance | null | undefined) ?? null;
}

function trimRetainedRiveProperties() {
  if (retainedPublicRiveProperties.instances.length <= 256) return;

  retainedPublicRiveProperties.instances =
    retainedPublicRiveProperties.instances.slice(-128);
  retainedPublicRiveProperties.numbers =
    retainedPublicRiveProperties.numbers.slice(-256);
  retainedPublicRiveProperties.strings =
    retainedPublicRiveProperties.strings.slice(-128);
  retainedPublicRiveProperties.enums =
    retainedPublicRiveProperties.enums.slice(-128);
  retainedPublicRiveProperties.colors =
    retainedPublicRiveProperties.colors.slice(-128);
  retainedPublicRiveProperties.triggers =
    retainedPublicRiveProperties.triggers.slice(-128);
}

function retainRiveProperties(instance: ViewModelInstance) {
  retainedPublicRiveProperties.instances.push(instance);

  const numberPaths = [
    "Coin/Item_Value",
    "Gem/Item_Value",
    "Energy_Bar/Energy_Bar",
    "Energy_Bar/Lives",
  ];

  for (const path of numberPaths) {
    const property = instance.numberProperty(path);
    if (property) retainedPublicRiveProperties.numbers.push(property);
  }

  const buttonText = instance.stringProperty("Button/State_1");
  const selection = instance.enumProperty("Item_Selection/Item_Selection");
  const barColor = instance.colorProperty("Energy_Bar/Bar_Color");
  const buttonPress = instance.triggerProperty("Button/Pressed");

  if (buttonText) retainedPublicRiveProperties.strings.push(buttonText);
  if (selection) retainedPublicRiveProperties.enums.push(selection);
  if (barColor) retainedPublicRiveProperties.colors.push(barColor);
  if (buttonPress) retainedPublicRiveProperties.triggers.push(buttonPress);

  trimRetainedRiveProperties();
}

function mutateRetainedRiveProperties(count: number) {
  for (let pass = 0; pass < STALE_MUTATION_PASSES; pass += 1) {
    for (const [index, property] of retainedPublicRiveProperties.numbers.entries()) {
      try {
        property.value = (count * (index + 3 + pass)) % 5000;
      } catch (error) {
        console.error("[PublicRive] stale number mutation failed", error);
      }
    }

    for (const [index, property] of retainedPublicRiveProperties.strings.entries()) {
      try {
        property.value = `stale-${count}-${pass}-${index}`;
      } catch (error) {
        console.error("[PublicRive] stale string mutation failed", error);
      }
    }

    for (const [index, property] of retainedPublicRiveProperties.enums.entries()) {
      try {
        property.value = (count + index + pass) % 2 === 0 ? "Coin" : "Gem";
      } catch (error) {
        console.error("[PublicRive] stale enum mutation failed", error);
      }
    }

    for (const [index, property] of retainedPublicRiveProperties.colors.entries()) {
      try {
        property.value =
          (count + index + pass) % 2 === 0 ? 0xff44ff88 : 0xffff4477;
      } catch (error) {
        console.error("[PublicRive] stale color mutation failed", error);
      }
    }

    for (const property of retainedPublicRiveProperties.triggers) {
      try {
        property.trigger();
      } catch (error) {
        console.error("[PublicRive] stale trigger mutation failed", error);
      }
    }
  }
}

const PublicRewardsRive = forwardRef<PublicRewardsRef, { riveFile: RiveFile }>(
  ({ riveFile }, ref) => {
    const { riveViewRef, setHybridRef } = useRive();
    const instance = getViewModelInstance(useViewModelInstance(riveViewRef));
    const hammerCountRef = useRef(0);

    const { setValue: setCoinValue } = useRiveNumber(
      "Coin/Item_Value",
      instance,
    );
    const { setValue: setGemValue } = useRiveNumber(
      "Gem/Item_Value",
      instance,
    );
    const { setValue: setEnergyValue } = useRiveNumber(
      "Energy_Bar/Energy_Bar",
      instance,
    );
    const { setValue: setLivesValue } = useRiveNumber(
      "Energy_Bar/Lives",
      instance,
    );
    const { setValue: setButtonText } = useRiveString(
      "Button/State_1",
      instance,
    );
    const { setValue: setSelection } = useRiveEnum(
      "Item_Selection/Item_Selection",
      instance,
    );
    const { setValue: setBarColor } = useRiveColor(
      "Energy_Bar/Bar_Color",
      instance,
    );
    const { trigger: pressButton } = useRiveTrigger(
      "Button/Pressed",
      instance,
    );

    const hammer = useCallback(() => {
      hammerCountRef.current += 1;
      const count = hammerCountRef.current;

      setCoinValue((count * 7) % 5000);
      setGemValue((count * 11) % 5000);
      setEnergyValue(count % 100);
      setLivesValue(count % 6);
      setButtonText(`Open trends ${count}`);
      setSelection(count % 2 === 0 ? "Coin" : "Gem");
      setBarColor(count % 2 === 0 ? "#44ff88" : "#ff4477");
      pressButton?.();
      riveViewRef?.playIfNeeded();
    }, [
      pressButton,
      riveViewRef,
      setBarColor,
      setButtonText,
      setCoinValue,
      setEnergyValue,
      setGemValue,
      setLivesValue,
      setSelection,
    ]);

    useImperativeHandle(ref, () => ({ hammer }));

    useEffect(() => {
      if (!instance) return;

      retainRiveProperties(instance);
      hammer();
      riveViewRef?.play();
    }, [hammer, instance, riveViewRef]);

    return (
      <RiveView
        hybridRef={setHybridRef}
        file={riveFile}
        fit={Fit.Contain}
        dataBind={DataBindMode.Auto}
        autoPlay
        style={styles.publicRiveView}
        pointerEvents="none"
        onError={(e) => console.error(`Public rewards Rive error: ${e.message}`)}
      />
    );
  },
);

PublicRewardsRive.displayName = "PublicRewardsRive";

function PublicRewardsRiveRepro({
  stalePropertyStressEnabled,
}: {
  stalePropertyStressEnabled: boolean;
}) {
  const publicRiveRefs = useRef<Array<PublicRewardsRef | null>>([]);
  const staleMutationCountRef = useRef(0);
  const { riveFile, error } = useRiveFile("rewards");

  useEffect(() => {
    if (!riveFile) return;

    const id = setInterval(() => {
      staleMutationCountRef.current += 1;
      const count = staleMutationCountRef.current;

      for (const riveRef of publicRiveRefs.current) {
        riveRef?.hammer();
      }

      if (stalePropertyStressEnabled) {
        mutateRetainedRiveProperties(count);
      }
    }, TRIGGER_HAMMER_INTERVAL_MS);

    return () => clearInterval(id);
  }, [riveFile, stalePropertyStressEnabled]);

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.statusText}>Rive load error: {error.message}</Text>
      </View>
    );
  }

  if (!riveFile) {
    return (
      <View style={styles.centered}>
        <Text style={styles.statusText}>Loading rewards.riv...</Text>
      </View>
    );
  }

  return (
    <View style={styles.publicRiveRoot} pointerEvents="none">
      {Array.from({ length: PUBLIC_RIVE_VIEW_COUNT }, (_, index) => (
        <View
          key={index}
          style={[
            index === 0 ? styles.publicRivePrimary : styles.publicRiveInset,
            index > 0 && {
              opacity: 0.45 + (index % 3) * 0.15,
              right: 12 + (index % 4) * 86,
              top: 48 + Math.floor(index / 4) * 96,
            },
          ]}
        >
          <PublicRewardsRive
            ref={(riveRef) => {
              publicRiveRefs.current[index] = riveRef;
            }}
            riveFile={riveFile}
          />
        </View>
      ))}
    </View>
  );
}

function NitroStressLayer() {
  const [tick, setTick] = useState(0);
  const [callbackCount, setCallbackCount] = useState(0);
  const retainedRefs = useRef<NitroStressViewRef[]>([]);

  useEffect(() => {
    const id = setInterval(() => {
      setTick((current) => current + 1);
    }, 16);

    return () => clearInterval(id);
  }, []);

  const tickCallback = useMemo(
    () =>
      stressCallback({
        onTick: () => {
          setCallbackCount((current) => current + 1);
        },
      }),
    [],
  );

  useEffect(() => {
    const id = setInterval(() => {
      for (const [index, hybridRef] of retainedRefs.current.entries()) {
        try {
          hybridRef.pulse(tick + index);
        } catch (error) {
          console.error("[NitroStressView] stale pulse failed", error);
        }
      }

      if (retainedRefs.current.length > 512) {
        retainedRefs.current = retainedRefs.current.slice(-256);
      }
    }, 16);

    return () => clearInterval(id);
  }, [tick]);

  return (
    <View style={styles.nitroStressLayer} pointerEvents="none">
      {Array.from({ length: NITRO_VIEW_COUNT }, (_, index) => {
        const value = tick + index;
        const hue = (value * 47) % 255;
        const color = `#${hue.toString(16).padStart(2, "0")}33aa`;

        return (
          <NitroStressView
            key={`${index}-${tick % 3}`}
            value={value}
            label={`stress-${index}`}
            color={color}
            payload={{
              value,
              label: `payload-${tick}-${callbackCount}`,
              nested: {
                count: tick % 1000,
                enabled: tick % 2 === 0,
              },
            }}
            tickCallback={tickCallback}
            shouldAnimate={tick % 4 !== 0}
            hybridRef={{
              f: (hybridRef: NitroStressViewRef | null) => {
                if (hybridRef) {
                  retainedRefs.current.push(hybridRef);
                }
              },
            }}
            style={[
              styles.nitroStressView,
              {
                left: (index % 4) * 82,
                top: Math.floor(index / 4) * 34,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

export default function App() {
  const [mounted, setMounted] = useState(true);
  const [cycle, setCycle] = useState(0);
  const [startupRace, setStartupRace] = useState(true);
  const [publicRiveEnabled, setPublicRiveEnabled] = useState(
    DEFAULT_PUBLIC_RIVE_ENABLED,
  );
  const [nitroEnabled, setNitroEnabled] = useState(DEFAULT_NITRO_ENABLED);
  const [nitroViewEnabled, setNitroViewEnabled] = useState(
    DEFAULT_NITRO_VIEW_ENABLED,
  );
  const [staleRivePropertyStressEnabled, setStaleRivePropertyStressEnabled] =
    useState(DEFAULT_STALE_RIVE_PROPERTY_STRESS_ENABLED);
  const [nitroStatus, setNitroStatus] = useState("not started");

  useEffect(() => {
    if (!startupRace) return;

    const id = setInterval(() => {
      setMounted(false);
      setCycle((current) => current + 1);

      setTimeout(() => {
        setMounted(true);
      }, REMOUNT_GAP_MS);
    }, AUTO_REMOUNT_INTERVAL_MS);

    return () => clearInterval(id);
  }, [startupRace]);

  useEffect(() => {
    if (!staleRivePropertyStressEnabled) return;

    let count = 0;
    const id = setInterval(() => {
      count += 1;
      mutateRetainedRiveProperties(count);
    }, TRIGGER_HAMMER_INTERVAL_MS);

    return () => clearInterval(id);
  }, [staleRivePropertyStressEnabled]);

  useEffect(() => {
    if (!nitroEnabled) {
      setNitroStatus("disabled");
      return;
    }

    let runs = 0;
    const id = setInterval(() => {
      runs += 1;

      try {
        const result = hammerNitroObjects(NITRO_HAMMER_ITERATIONS);
        setNitroStatus(
          `runs=${runs} created=${result.created} boxed=${result.boxed} disposed=${result.disposed} checksum=${result.checksum}`,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setNitroStatus(`error=${message}`);
        console.error("[NitroRepro] hammer failed", error);
      }
    }, NITRO_HAMMER_INTERVAL_MS);

    return () => clearInterval(id);
  }, [nitroEnabled]);

  const remount = useCallback(() => {
    setMounted(false);
    setCycle((current) => current + 1);
    setTimeout(() => {
      setMounted(true);
    }, REMOUNT_GAP_MS);
  }, []);

  const status = useMemo(
    () =>
      `mounted=${mounted ? "yes" : "no"} cycle=${cycle} publicViews=${PUBLIC_RIVE_VIEW_COUNT} startupRace=${startupRace ? "yes" : "no"}`,
    [cycle, mounted, startupRace],
  );

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      {publicRiveEnabled && (
        <PublicRewardsRiveRepro
          key={`public-${cycle}`}
          stalePropertyStressEnabled={staleRivePropertyStressEnabled}
        />
      )}
      {nitroViewEnabled && mounted && <NitroStressLayer />}
      <View style={styles.controlPanel}>
        <Text style={styles.title}>Public Rive/Nitro repro</Text>
        <Text style={styles.statusText}>{status}</Text>
        <Text style={styles.statusText}>nitro {nitroStatus}</Text>
        <Text style={styles.statusText}>
          publicRive={publicRiveEnabled ? "on" : "off"} staleRiveProps=
          {staleRivePropertyStressEnabled ? "on" : "off"} nitroView=
          {nitroViewEnabled ? "on" : "off"}
        </Text>
        <View style={styles.buttonRow}>
          <Button label="Remount" onPress={remount} />
          <Button
            label={`Startup ${startupRace ? "on" : "off"}`}
            onPress={() => setStartupRace((current) => !current)}
          />
          <Button
            label="Crash loop"
            onPress={remount}
          />
        </View>
        <View style={styles.buttonRow}>
          <Button
            label={publicRiveEnabled ? "Public Rive on" : "Public Rive off"}
            onPress={() => setPublicRiveEnabled((current) => !current)}
          />
          <Button
            label={
              staleRivePropertyStressEnabled
                ? "Stale props on"
                : "Stale props off"
            }
            onPress={() =>
              setStaleRivePropertyStressEnabled((current) => !current)
            }
          />
        </View>
        <View style={styles.buttonRow}>
          <Button
            label={nitroEnabled ? "Nitro on" : "Nitro off"}
            onPress={() => setNitroEnabled((current) => !current)}
          />
          <Button
            label={nitroViewEnabled ? "Nitro view on" : "Nitro view off"}
            onPress={() => setNitroViewEnabled((current) => !current)}
          />
        </View>
      </View>
    </View>
  );
}

function Button({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable style={styles.button} onPress={onPress}>
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#050506",
  },
  publicRiveRoot: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  publicRiveView: {
    width: "100%",
    height: "100%",
  },
  publicRivePrimary: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  publicRiveInset: {
    position: "absolute",
    right: 24,
    top: 64,
    width: 180,
    height: 180,
    opacity: 0.7,
  },
  controlPanel: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 40,
    zIndex: 10,
    gap: 10,
    padding: 12,
    borderRadius: 8,
    backgroundColor: "rgba(8, 8, 10, 0.82)",
  },
  title: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },
  statusText: {
    color: "#d7d7dd",
    fontSize: 12,
  },
  buttonRow: {
    flexDirection: "row",
    gap: 8,
  },
  button: {
    flex: 1,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    backgroundColor: "#ffffff",
  },
  buttonText: {
    color: "#050506",
    fontSize: 12,
    fontWeight: "700",
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  nitroStressLayer: {
    position: "absolute",
    left: 12,
    right: 12,
    top: 120,
    height: 280,
    zIndex: 4,
  },
  nitroStressView: {
    position: "absolute",
    width: 76,
    height: 28,
  },
});
