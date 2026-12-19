import 'package:material_ui/material_ui.dart';
import 'package:flutter_svg/flutter_svg.dart';

/// Official TUKUBI brand logo lockup loaded from verified assets copied from
/// `apps/web/public/brand/`. Never invents or alters symbol geometry.
class TukubiLogo extends StatelessWidget {
  const TukubiLogo({super.key, this.height = 36, this.symbolOnly = false});

  final double height;
  final bool symbolOnly;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final asset = symbolOnly
        ? 'assets/branding/tukubi-symbol.svg'
        : isDark
        ? 'assets/branding/tukubi-logo-compact.svg'
        : 'assets/branding/tukubi-logo.svg';

    return Semantics(
      label: 'TUKUBI',
      image: true,
      child: SvgPicture.asset(
        asset,
        height: height,
        fit: BoxFit.contain,
        placeholderBuilder: (_) => SizedBox(
          height: height,
          width: symbolOnly ? height : height * 3,
        ),
      ),
    );
  }
}
