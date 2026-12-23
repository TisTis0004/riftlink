declare module "react-native" {
  import type * as React from "react";

  export type StyleProp<T = Record<string, unknown>> =
    | T
    | null
    | undefined
    | false
    | Array<StyleProp<T>>;

  export interface ViewStyle {
    [key: string]: any;
  }

  export interface TextStyle extends ViewStyle {
    [key: string]: any;
  }

  export interface ImageStyle extends ViewStyle {
    [key: string]: any;
  }

  export interface BaseProps {
    style?: StyleProp<any>;
    testID?: string;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    accessibilityState?: Record<string, unknown>;
    children?: React.ReactNode;
    [key: string]: any;
  }

  export const View: React.ComponentType<BaseProps>;
  export const SafeAreaView: React.ComponentType<BaseProps>;
  export const Text: React.ComponentType<BaseProps & { numberOfLines?: number; ellipsizeMode?: string }>;
  export const Pressable: React.ComponentType<
    BaseProps & {
      onPress?: (e?: any) => void;
      onLongPress?: (e?: any) => void;
      disabled?: boolean;
      style?: StyleProp<any> | ((state: { pressed: boolean; hovered?: boolean; focused?: boolean }) => StyleProp<any>);
    }
  >;
  export const TouchableOpacity: React.ComponentType<BaseProps & { onPress?: (e?: any) => void; disabled?: boolean; activeOpacity?: number }>;
  export const ScrollView: React.ComponentType<
    BaseProps & {
      horizontal?: boolean;
      showsHorizontalScrollIndicator?: boolean;
      showsVerticalScrollIndicator?: boolean;
      contentContainerStyle?: StyleProp<any>;
      keyboardShouldPersistTaps?: "always" | "never" | "handled";
    }
  >;
  export const FlatList: React.ComponentType<BaseProps & { data: any[]; renderItem: (info: { item: any; index: number }) => React.ReactNode; keyExtractor?: (item: any, index: number) => string; numColumns?: number }>;
  export const TextInput: React.ComponentType<
    BaseProps & {
      value?: string;
      defaultValue?: string;
      onChangeText?: (text: string) => void;
      onSubmitEditing?: (e?: any) => void;
      placeholder?: string;
      placeholderTextColor?: string;
      multiline?: boolean;
      numberOfLines?: number;
      editable?: boolean;
      autoCapitalize?: "none" | "sentences" | "words" | "characters";
      autoCorrect?: boolean;
      secureTextEntry?: boolean;
      returnKeyType?: string;
      keyboardType?: string;
    }
  >;
  export const Image: React.ComponentType<
    BaseProps & {
      source: { uri?: string } | number | string;
      resizeMode?: "cover" | "contain" | "stretch" | "repeat" | "center";
      onLoad?: (e?: any) => void;
      onLoadEnd?: () => void;
      onError?: (e?: any) => void;
    }
  >;
  export const Modal: React.ComponentType<
    BaseProps & {
      visible?: boolean;
      transparent?: boolean;
      animationType?: "none" | "slide" | "fade";
      onRequestClose?: () => void;
    }
  >;
  export const Switch: React.ComponentType<
    BaseProps & {
      value?: boolean;
      onValueChange?: (val: boolean) => void;
      disabled?: boolean;
      trackColor?: { false?: string; true?: string };
      thumbColor?: string;
    }
  >;
  export const ActivityIndicator: React.ComponentType<BaseProps & { size?: "small" | "large" | number; color?: string }>;

  export namespace Animated {
    export class Value {
      constructor(value: number);
      setValue(value: number): void;
      interpolate(config: { inputRange: number[]; outputRange: Array<number | string> }): any;
    }
    export interface CompositeAnimation {
      start(callback?: (result: { finished: boolean }) => void): void;
      stop(): void;
      reset(): void;
    }
    export function timing(value: Value, config: { toValue: number; duration?: number; useNativeDriver?: boolean; easing?: any }): CompositeAnimation;
    export function spring(value: Value, config: { toValue: number; useNativeDriver?: boolean; [key: string]: any }): CompositeAnimation;
    export function sequence(animations: CompositeAnimation[]): CompositeAnimation;
    export function parallel(animations: CompositeAnimation[]): CompositeAnimation;
    export function loop(animation: CompositeAnimation, config?: { iterations?: number }): CompositeAnimation;
    export const View: React.ComponentType<BaseProps>;
    export const Text: React.ComponentType<BaseProps>;
    export const Image: React.ComponentType<BaseProps>;
  }

  export const StyleSheet: {
    create<T extends Record<string, any>>(styles: T): T;
    flatten<T>(style: StyleProp<T>): T;
    absoluteFillObject: ViewStyle;
    hairlineWidth: number;
  };

  export const Platform: {
    OS: "ios" | "android" | "web" | "windows" | "macos";
    select<T>(specifics: Partial<Record<"ios" | "android" | "web" | "default", T>>): T | undefined;
  };

  export const Dimensions: {
    get(dim: "window" | "screen"): { width: number; height: number; scale: number; fontScale: number };
    addEventListener(type: "change", handler: (dims: { window: { width: number; height: number } }) => void): { remove: () => void };
  };

  export const AppState: {
    currentState: string;
    addEventListener(type: "change", handler: (state: string) => void): { remove: () => void };
  };
}
