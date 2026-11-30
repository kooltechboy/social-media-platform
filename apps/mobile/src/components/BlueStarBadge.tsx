import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from './Icon';
import { TOKENS } from '../theme/tokens';

export interface BlueStarBadgeProps {
  isOfficial?: boolean;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Unified Verified Blue Star & Official Gold Badge for TUKUBI Mobile.
 * Uses signature Caribbean Blue (`TOKENS.ocean` #0EA5E9) for verified accounts
 * and Golden Hour Gold (`TOKENS.gold` #F59E0B) exclusively for official accounts.
 */
export function BlueStarBadge({ isOfficial = false, size = 14, style }: BlueStarBadgeProps) {
  const label = isOfficial ? 'Official Account' : 'Verified Blue Star';
  const color = isOfficial ? TOKENS.gold : TOKENS.ocean;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[{ justifyContent: 'center', alignItems: 'center' }, style]}
    >
      <Ionicons name="star" size={size} color={color} />
    </View>
  );
}

export default BlueStarBadge;
