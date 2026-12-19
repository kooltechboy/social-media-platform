import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';

import '../../app/theme/tukubi_tokens.dart';

/// Cached network avatar with accessible initials fallback (no fake stock URLs).
class TukubiAvatar extends StatelessWidget {
  const TukubiAvatar({
    super.key,
    required this.name,
    this.imageUrl,
    this.radius = 20,
    this.showBorder = false,
  });

  final String name;
  final String? imageUrl;
  final double radius;
  final bool showBorder;

  String get _initials {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty);
    if (parts.isEmpty) return 'T';
    if (parts.length == 1) return parts.first.substring(0, 1).toUpperCase();
    return '${parts.first[0]}${parts.last[0]}'.toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tukubi;
    final diameter = radius * 2;
    final url = imageUrl?.trim();
    final hasValidUrl =
        url != null && (url.startsWith('https://') || url.startsWith('http://'));

    final content = hasValidUrl
        ? ClipOval(
            child: CachedNetworkImage(
              imageUrl: url,
              width: diameter,
              height: diameter,
              fit: BoxFit.cover,
              memCacheWidth: (diameter * 2).round(),
              memCacheHeight: (diameter * 2).round(),
              errorWidget: (_, _, _) => _fallback(tokens),
              placeholder: (_, _) => _fallback(tokens),
            ),
          )
        : _fallback(tokens);

    return Semantics(
      label: name,
      image: true,
      child: Container(
        width: diameter,
        height: diameter,
        decoration: showBorder
            ? BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(
                  color: TukubiBrandColors.caribbeanTeal,
                  width: 2,
                ),
              )
            : null,
        child: content,
      ),
    );
  }

  Widget _fallback(TukubiSurfaceTheme tokens) {
    return CircleAvatar(
      radius: radius,
      backgroundColor: tokens.surfaceRaised,
      foregroundColor: TukubiBrandColors.caribbeanTeal,
      child: Text(
        _initials,
        style: TextStyle(
          fontSize: radius * 0.65,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}
