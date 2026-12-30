export * from "./types";
export { BADGES, getBadge, type BadgeData, type BadgeId, type BadgeText } from "./badges/data";
export { sizeOf, toDataUri, toGrey, toPaths, toSvg, validateArt, type PixelArt } from "./badges/pixels";
export { PixelSvg, type PixelSvgProps } from "./badges/PixelSvg";
export { Badge, type BadgeProps, type BadgeSource } from "./badges/Badge";
export { BadgeUnlock, type BadgeUnlockHandle, type BadgeUnlockProps } from "./badges/BadgeUnlock";

export {
  getMotionPreference, onMotionPreferenceChange, prefersReducedMotion, setMotionPreference, withMotion, type MotionPreference,
} from "./motion/motion";
export {
  fade, MOTION, pop, slip, type Gesture, type GestureOptions, type Phase, type Side,
} from "./motion/gestures";
export { unlockTimeline, type UnlockTimelineOptions } from "./motion/unlock";
export { travel, type Travel } from "./motion/travel";
export { Swap, type SwapProps } from "./motion/Swap";
export { Reveal, type RevealProps } from "./motion/Reveal";
export { CountUp, type CountUpProps } from "./motion/CountUp";

export { tierLabel, tierOf, TIERS, type Tier } from "./rarity/tier";
export { RarityBadge, type RarityBadgeProps } from "./rarity/RarityBadge";
export { percent, TierLabel, type TierLabelProps } from "./rarity/TierLabel";
export { Sparkles, type SparklesProps } from "./rarity/Sparkles";
export { CompletedFrame, type CompletedFrameProps } from "./rarity/CompletedFrame";
export { CompletionCelebration, type CompletionCelebrationProps } from "./rarity/CompletionCelebration";

export { UnlockToast, type PlayResult, type UnlockToastHandle, type UnlockToastProps } from "./toast/UnlockToast";
export { parseCorner, ToastStage, type ToastStageHandle, type ToastStageProps } from "./toast/ToastStage";
export { holdFor, PlayQueue } from "./toast/queue";
export { cueLength, DEFAULT_VOLUME, playCue, type Cue } from "./toast/sound";
export { ChallengeTray, type ChallengeTrayProps } from "./challenge/ChallengeTray";
export { kindLabel, THEME_INFO, toastSentence, type ThemeInfo } from "./toast/copy";

export { Led, LogoMark, Wordmark, type LedProps, type LedState, type LogoMarkProps, type WordmarkProps } from "./brand/Brand";
export { MARK } from "./brand/mark";
export { GameScene, getScene, type SceneName } from "./scene/GameScene";

export {
  Button, IconButton, type ButtonProps, type ButtonVariant, type ControlSize, type IconButtonProps,
} from "./controls/Button";
export {
  Progress, SegmentedControl, Slider, Switch, TextField,
  type ProgressProps, type SegmentedControlProps, type SegmentOption, type SliderProps, type SwitchProps, type TextFieldProps,
} from "./controls/fields";
export { Tabs, type TabOption, type TabsProps } from "./controls/Tabs";
export { Tooltip, type TooltipProps } from "./controls/Tooltip";
export { Dialog, type DialogProps } from "./controls/Dialog";
export { Icon, ICONS, type IconName, type IconProps } from "./controls/Icon";
