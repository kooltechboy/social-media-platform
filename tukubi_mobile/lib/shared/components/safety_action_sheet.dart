import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../app/theme/tukubi_tokens.dart';
import '../../core/errors/app_exception.dart';
import '../../features/safety/data/safety_repository.dart';

/// App Store / Play UGC compliance action sheet allowing real reporting and
/// blocking backed by `submit_content_report` (`00124`) and `public.blocks`.
class SafetyActionSheet extends ConsumerStatefulWidget {
  const SafetyActionSheet({
    super.key,
    required this.targetType,
    required this.targetId,
    required this.targetUserId,
    this.onBlocked,
    this.onDelete,
    this.isOwner = false,
  });

  final String targetType; // 'post' | 'comment' | 'profile' | 'message'
  final String targetId;
  final String targetUserId;
  final VoidCallback? onBlocked;
  final VoidCallback? onDelete;
  final bool isOwner;

  static Future<void> show(
    BuildContext context, {
    required String targetType,
    required String targetId,
    required String targetUserId,
    VoidCallback? onBlocked,
    VoidCallback? onDelete,
    bool isOwner = false,
  }) {
    return showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (_) => SafetyActionSheet(
        targetType: targetType,
        targetId: targetId,
        targetUserId: targetUserId,
        onBlocked: onBlocked,
        onDelete: onDelete,
        isOwner: isOwner,
      ),
    );
  }

  @override
  ConsumerState<SafetyActionSheet> createState() => _SafetyActionSheetState();
}

class _SafetyActionSheetState extends ConsumerState<SafetyActionSheet> {
  static const List<String> _reasons = <String>[
    'spam',
    'harassment',
    'hate_speech',
    'nudity_or_sexual',
    'violence',
    'scam_or_fraud',
    'other',
  ];

  bool _busy = false;
  bool _reporting = false;

  String _labelForReason(String code) => switch (code) {
    'spam' => 'Spam or misleading',
    'harassment' => 'Harassment or bullying',
    'hate_speech' => 'Hate speech',
    'nudity_or_sexual' => 'Nudity or sexual content',
    'violence' => 'Violence or threats',
    'scam_or_fraud' => 'Scam or fraud',
    _ => 'Other safety concern',
  };

  Future<void> _submitReport(String reason) async {
    final repo = ref.read(safetyRepositoryProvider);
    if (repo == null) return;
    setState(() => _busy = true);
    try {
      await repo.reportContent(
        targetType: widget.targetType,
        targetId: widget.targetId,
        reason: reason,
      );
      if (!mounted) return;
      Navigator.of(context).pop();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Report submitted. Thank you.')),
      );
    } on AppException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _blockUser() async {
    final repo = ref.read(safetyRepositoryProvider);
    if (repo == null) return;
    setState(() => _busy = true);
    try {
      await repo.blockUser(widget.targetUserId);
      if (!mounted) return;
      Navigator.of(context).pop();
      widget.onBlocked?.call();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('User blocked.')),
      );
    } on AppException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.only(bottom: TukubiSpacing.md),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (_reporting) ...[
              ListTile(
                leading: const Icon(Icons.arrow_back_rounded),
                title: const Text('Choose a reason'),
                onTap: () => setState(() => _reporting = false),
              ),
              const Divider(height: 1),
              ..._reasons.map(
                (r) => ListTile(
                  title: Text(_labelForReason(r)),
                  enabled: !_busy,
                  onTap: () => _submitReport(r),
                ),
              ),
            ] else ...[
              if (widget.isOwner && widget.onDelete != null)
                ListTile(
                  leading: const Icon(
                    Icons.delete_outline_rounded,
                    color: TukubiBrandColors.danger,
                  ),
                  title: const Text(
                    'Delete',
                    style: TextStyle(color: TukubiBrandColors.danger),
                  ),
                  onTap: () {
                    Navigator.of(context).pop();
                    widget.onDelete!();
                  },
                ),
              if (!widget.isOwner) ...[
                ListTile(
                  leading: const Icon(Icons.flag_outlined),
                  title: const Text('Report'),
                  enabled: !_busy,
                  onTap: () => setState(() => _reporting = true),
                ),
                ListTile(
                  leading: const Icon(
                    Icons.block_rounded,
                    color: TukubiBrandColors.danger,
                  ),
                  title: const Text(
                    'Block user',
                    style: TextStyle(color: TukubiBrandColors.danger),
                  ),
                  enabled: !_busy,
                  onTap: _blockUser,
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }
}
