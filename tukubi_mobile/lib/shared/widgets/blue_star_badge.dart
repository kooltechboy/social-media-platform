import 'package:material_ui/material_ui.dart';

import '../../app/theme/tukubi_tokens.dart';

/// Official TUKUBI verified blue-star badge reflecting `profiles.is_verified`
/// (migration `00126_verified_blue_star_accounts.sql`).
class BlueStarBadge extends StatelessWidget {
  const BlueStarBadge({super.key, this.size = 16});

  final double size;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Verified account',
      child: Icon(
        Icons.verified_rounded,
        size: size,
        color: TukubiBrandColors.oceanBlue,
      ),
    );
  }
}
